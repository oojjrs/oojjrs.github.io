using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.FlowAnalysis;
using Microsoft.CodeAnalysis.Operations;

public sealed class Program
{
    private sealed record Edge(string Caller, int Line, int Offset, int End, string Target, string Call);

    private sealed record Input(string[] Files, Dictionary<string, int[][]> Targets, string[]? UnityReferences, bool HasImplicitUsings);

    private sealed record Method(string Name, string File, int Line, string Body);

    private readonly HashSet<Edge> _edges = new();
    private readonly HashSet<string> _entries = new();
    private readonly HashSet<string> _gaps = new();
    private readonly Dictionary<string, Method> _methods = new();
    private readonly HashSet<string> _names = new();
    private readonly HashSet<string> _qualifiedNames = new();
    private readonly HashSet<string> _targets = new();

    private static string GetKey(SyntaxNode node)
    {
        return $"{node.SyntaxTree.FilePath}:{GetLine(node)}:{node.SpanStart}";
    }

    private static int GetLine(SyntaxNode node)
    {
        return node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
    }

    private static ISymbol? GetOriginal(ISymbol? symbol)
    {
        if (symbol is not IMethodSymbol method)
            return symbol?.OriginalDefinition;
        method = (method.ReducedFrom ?? method).OriginalDefinition;
        return method.PartialDefinitionPart ?? method;
    }

    private static bool IsCallable(SyntaxNode node)
    {
        return node is MethodDeclarationSyntax or LocalFunctionStatementSyntax or ConstructorDeclarationSyntax or AccessorDeclarationSyntax or PropertyDeclarationSyntax { ExpressionBody: not null };
    }

    private static bool IsChanged(SyntaxNode node, int[][] ranges)
    {
        var lines = node.GetLocation().GetLineSpan();
        return ranges.Any(r => (r[0] <= lines.EndLinePosition.Line + 1) && (r[1] >= lines.StartLinePosition.Line + 1));
    }

    private static bool IsEntry(ISymbol symbol, CSharpCompilation assembly)
    {
        if (symbol is not IMethodSymbol method)
            return false;
        if (method.MethodKind != MethodKind.Ordinary)
            return false;
        if (method.IsStatic)
            return (assembly.Options.OutputKind == OutputKind.ConsoleApplication) && (method.Name == "Main") && SymbolEqualityComparer.Default.Equals(method, assembly.GetEntryPoint(default));
        if ((method.Parameters.Length != 0) || method.IsGenericMethod || (method.ReturnsVoid == false))
            return false;
        if (method.Name is not ("Update" or "FixedUpdate" or "LateUpdate" or "OnEnable" or "OnDisable" or "OnDestroy" or "Awake" or "Start"))
            return false;

        var behaviour = assembly.GetTypeByMetadataName("UnityEngine.MonoBehaviour");
        if (behaviour?.ContainingAssembly.Name != "UnityEngine.CoreModule")
            return false;
        for (var type = method.ContainingType.BaseType; type != null; type = type.BaseType)
        {
            if (SymbolEqualityComparer.Default.Equals(type, behaviour))
                return true;
        }
        return false;
    }

    private static bool IsUnreachable(SemanticModel model, SyntaxNode reference, SyntaxNode caller)
    {
        var operation = model.GetOperation(reference) ?? model.GetOperation(caller);
        var locals = new Stack<IMethodSymbol>();
        while (operation?.Parent != null)
        {
            if (operation is ILocalFunctionOperation local)
                locals.Push(local.Symbol);
            operation = operation.Parent;
        }
        var graph = operation switch
        {
            IMethodBodyOperation method => ControlFlowGraph.Create(method),
            IConstructorBodyOperation constructor => ControlFlowGraph.Create(constructor),
            IBlockOperation block => ControlFlowGraph.Create(block),
            _ => null
        };
        while (locals.TryPop(out var symbol))
            graph = graph?.GetLocalFunctionControlFlowGraph(symbol) ?? throw new InvalidOperationException("Unresolved local caller: " + GetKey(caller));
        if (graph != null)
        {
            var blocks = graph.Blocks.Where(b => b.Operations.Any(o => o.DescendantsAndSelf().Any(x => x.Syntax == reference)) || (b.BranchValue?.DescendantsAndSelf().Any(x => x.Syntax == reference) == true)).ToArray();
            if ((blocks.Length > 0) && (blocks.Any(b => b.IsReachable) == false))
                return true;
        }

        foreach (var ancestor in reference.Ancestors())
        {
            if ((ancestor is ConditionalAccessExpressionSyntax access) && access.WhenNotNull.Span.Contains(reference.Span) && (model.GetConstantValue(access.Expression) is { HasValue: true, Value: null }))
                return true;
            if (((ancestor is ForStatementSyntax loop) && loop.Incrementors.Any(i => i.Span.Contains(reference.Span))) || ((ancestor is DoStatementSyntax repeat) && repeat.Condition.Span.Contains(reference.Span)))
            {
                var body = model.AnalyzeControlFlow(ancestor is ForStatementSyntax step ? step.Statement : ((DoStatementSyntax)ancestor).Statement);
                if ((body?.StartPointIsReachable == false) || ((body?.EndPointIsReachable == false) && (body.ExitPoints.OfType<ContinueStatementSyntax>().Any(c => model.AnalyzeControlFlow(c)?.StartPointIsReachable == true) == false)))
                    return true;
            }
            if (ancestor is StatementSyntax statement and not (LocalFunctionStatementSyntax or BlockSyntax))
                return model.AnalyzeControlFlow(statement)?.StartPointIsReachable == false;
            if (IsCallable(ancestor))
                break;
            if ((ancestor is ConditionalExpressionSyntax conditional) && (model.GetConstantValue(conditional.Condition) is { HasValue: true, Value: bool test }) && (test ? conditional.WhenFalse : conditional.WhenTrue).Span.Contains(reference.Span))
                return true;
            if ((ancestor is BinaryExpressionSyntax binary) && binary.Right.Span.Contains(reference.Span) && (model.GetConstantValue(binary.Left) is { HasValue: true } left))
            {
                if ((binary.IsKind(SyntaxKind.LogicalAndExpression) && (left.Value is false)) || (binary.IsKind(SyntaxKind.LogicalOrExpression) && (left.Value is true)) || (binary.IsKind(SyntaxKind.CoalesceExpression) && (left.Value != null)))
                    return true;
            }
        }
        return false;
    }

    public static void Main()
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var input = JsonSerializer.Deserialize<Input>(Console.OpenStandardInput())!;
        var encoding = new UTF8Encoding(false, true);
        var trees = input.Files.Select(file => CSharpSyntaxTree.ParseText(File.ReadAllText(file, encoding), CSharpParseOptions.Default, file)).ToArray();
        var editorTrees = trees.ToArray();
        for (var i = 0; i < trees.Length; ++i)
        {
            if (input.UnityReferences != null)
                editorTrees[i] = CSharpSyntaxTree.ParseText(trees[i].GetText(), CSharpParseOptions.Default.WithPreprocessorSymbols("UNITY_EDITOR"), trees[i].FilePath);
        }

        Console.WriteLine(JsonSerializer.Serialize(new { normal = new Program().Trace(input, trees, editorTrees), unity = input.UnityReferences == null ? null : new Program().Trace(input, editorTrees, trees) }));
    }

    private void CheckInactive(SyntaxTree tree, SyntaxTree otherTrees, Input input)
    {
        var disabledSections = otherTrees.GetRoot().DescendantTrivia().Where(t => t.IsKind(SyntaxKind.DisabledTextTrivia)).ToArray();
        foreach (var part in tree.GetRoot().DescendantTrivia().Where(t => t.IsKind(SyntaxKind.DisabledTextTrivia)))
        {
            if (disabledSections.Any(t => t.Span.IntersectsWith(part.Span)) == false)
                continue;
            var tokens = SyntaxFactory.ParseTokens(part.ToString()).Select(t => t.ValueText).ToArray();
            for (var j = 0; j < tokens.Length; ++j)
            {
                if (_names.Contains(tokens[j]) || (((j >= 2) && (tokens[j - 1] == ".")) ? _qualifiedNames.Contains(tokens[j - 2] + "." + tokens[j]) : _qualifiedNames.Any(s => s.EndsWith("." + tokens[j], StringComparison.Ordinal))))
                    _gaps.Add("Unresolved conditional path: " + tree.FilePath);
            }

            if (input.Targets.TryGetValue(tree.FilePath, out var ranges))
            {
                var lines = tree.GetLineSpan(part.Span);
                if (ranges.Any(r => (r[0] <= lines.EndLinePosition.Line + 1) && (r[1] >= lines.StartLinePosition.Line + 1)))
                    _gaps.Add("Unsupported build condition: " + tree.FilePath);
            }
        }
    }

    private object Trace(Input input, SyntaxTree[] trees, SyntaxTree[] otherTrees)
    {
        var assembly = CSharpCompilation.Create("Trace", trees, (input.UnityReferences ?? ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator)).Select(file => MetadataReference.CreateFromFile(file)), new CSharpCompilationOptions(input.UnityReferences == null ? OutputKind.ConsoleApplication : OutputKind.DynamicallyLinkedLibrary));
        if (input.HasImplicitUsings)
            assembly = assembly.AddSyntaxTrees(CSharpSyntaxTree.ParseText("global using System; global using System.Collections.Generic; global using System.IO; global using System.Linq; global using System.Net.Http; global using System.Threading; global using System.Threading.Tasks;"));
        var pendingMethods = new Queue<SyntaxNode>();
        var models = new Dictionary<SyntaxTree, SemanticModel>();
        SemanticModel GetModel(SyntaxTree tree)
        {
            if (models.TryGetValue(tree, out var model) == false)
                models[tree] = model = assembly.GetSemanticModel(tree);
            return model;
        }

        var names = new Dictionary<string, List<SyntaxNode>>();
        var creations = new List<SyntaxNode>();
        foreach (var tree in trees)
        {
            input.Targets.TryGetValue(tree.FilePath, out var ranges);
            foreach (var node in tree.GetRoot().DescendantNodes())
            {
                if ((ranges != null) && IsChanged(node, ranges))
                {
                    if (IsCallable(node))
                    {
                        _targets.Add(GetKey(node));
                        pendingMethods.Enqueue(node);
                    }
                    else if (node is BaseMethodDeclarationSyntax or IndexerDeclarationSyntax or GlobalStatementSyntax or PrimaryConstructorBaseTypeSyntax or ParameterListSyntax { Parent: ClassDeclarationSyntax or StructDeclarationSyntax })
                    {
                        _gaps.Add("Unsupported changed executable: " + GetKey(node));
                    }
                }

                if (node is BaseObjectCreationExpressionSyntax or ConstructorInitializerSyntax)
                    creations.Add(node);
                if (node is not SimpleNameSyntax name)
                    continue;
                if (names.TryGetValue(name.Identifier.ValueText, out var uses) == false)
                    names[name.Identifier.ValueText] = uses = new();
                uses.Add(node);
            }
        }

        while (pendingMethods.TryDequeue(out var target))
        {
            var key = GetKey(target);
            if (_methods.ContainsKey(key))
                continue;
            if ((_methods.Count > 100) || (_edges.Count > 160))
                throw new InvalidOperationException("Caller graph exceeds the review budget. Narrow the change.");

            var symbol = GetModel(target.SyntaxTree).GetDeclaredSymbol(target) ?? throw new InvalidOperationException(key);
            var constructor = symbol is IMethodSymbol { MethodKind: MethodKind.Constructor };
            var property = (symbol as IMethodSymbol)?.AssociatedSymbol as IPropertySymbol;
            if (constructor)
            {
                foreach (var tree in trees)
                {
                    foreach (var baseType in tree.GetRoot().DescendantNodes().OfType<BaseTypeSyntax>())
                    {
                        if (SymbolEqualityComparer.Default.Equals(GetModel(tree).GetTypeInfo(baseType.Type).Type?.OriginalDefinition, symbol.ContainingType) == false)
                            continue;
                        if ((baseType.Parent?.Parent is not TypeDeclarationSyntax type) || (GetModel(tree).GetDeclaredSymbol(type) is not INamedTypeSymbol derived) || derived.InstanceConstructors.Any(c => (c.DeclaringSyntaxReferences.Length != 1) || (c.DeclaringSyntaxReferences[0].GetSyntax() is not ConstructorDeclarationSyntax { Initializer: not null })))
                            _gaps.Add("Implicit derived constructor needs verification: " + key);
                    }
                }
            }
            if (symbol.GetAttributes().Any(a => a.AttributeClass?.ToDisplayString() == "System.Diagnostics.ConditionalAttribute"))
                _gaps.Add("Conditional call needs verification: " + key);
            var name = constructor ? symbol.ContainingType.Name : property?.Name ?? symbol.Name;
            if (symbol.IsStatic)
                _qualifiedNames.Add(symbol.ContainingType.Name + "." + name);
            else if (symbol.DeclaredAccessibility != Accessibility.Private)
                _names.Add(name);
            if (IsEntry(symbol, assembly))
                _entries.Add(key);
            _methods[key] = new(symbol.ToDisplayString(), target.SyntaxTree.FilePath, GetLine(target), target.ToString());
            if (target.ContainsDiagnostics || symbol.IsAbstract || symbol.IsVirtual || symbol.IsOverride || (symbol.ContainingType.TypeKind == TypeKind.Interface) || symbol.ContainingType.AllInterfaces.Any(i => i.GetMembers(name).Any(m => SymbolEqualityComparer.Default.Equals(symbol.ContainingType.FindImplementationForInterfaceMember(m), property ?? symbol))))
                _gaps.Add("Unresolved dispatch or syntax: " + key);

            foreach (var use in constructor ? creations : names.GetValueOrDefault(name, []))
            {
                var model = GetModel(use.SyntaxTree);
                if ((symbol.DeclaredAccessibility == Accessibility.Private) && (model.IsAccessible(use.SpanStart, symbol) == false))
                    continue;
                if (use.Ancestors().OfType<InvocationExpressionSyntax>().Any(i => (i.Expression.ToString() == "nameof") && (model.GetOperation(i) is INameOfOperation)))
                    continue;
                SyntaxNode expression = use.Parent switch
                {
                    MemberAccessExpressionSyntax access when access.Name == use => access,
                    MemberBindingExpressionSyntax binding => binding,
                    _ => use
                };
                while ((property == null) && (symbol is IMethodSymbol) && (expression.Parent is ParenthesizedExpressionSyntax parentheses))
                    expression = parentheses;
                var invocation = expression.Parent as InvocationExpressionSyntax;
                var call = invocation?.Expression == expression ? invocation : null;
                SyntaxNode reference = (property != null) || (symbol is IPropertySymbol) ? use : (SyntaxNode?)call ?? use;
                var info = model.GetSymbolInfo(reference);
                if (SymbolEqualityComparer.Default.Equals(GetOriginal(info.Symbol), GetOriginal(property ?? symbol)) == false)
                {
                    var ambiguous = false;
                    foreach (var candidate in info.CandidateSymbols)
                    {
                        if (SymbolEqualityComparer.Default.Equals(GetOriginal(candidate), GetOriginal(property ?? symbol)))
                            ambiguous = true;
                    }
                    if ((info.Symbol == null) && (ambiguous || ((call != null) && ((symbol.IsStatic == false) || (expression is not MemberAccessExpressionSyntax member) || (member.Expression.ToString().Split('.').Last() == symbol.ContainingType.Name)))))
                        _gaps.Add("Unresolved call: " + GetKey(reference));
                    continue;
                }

                if ((property != null) && (property.ReturnsByRef == false) && (property.ReturnsByRefReadonly == false))
                {
                    var operation = model.GetOperation(expression);
                    if (operation is not IPropertyReferenceOperation)
                    {
                        _gaps.Add("Unresolved accessor: " + GetKey(expression));
                        continue;
                    }
                    while (operation.Parent is ITupleOperation or IParenthesizedOperation)
                        operation = operation.Parent;
                    var assignment = operation.Parent as IAssignmentOperation;
                    var assigned = assignment?.Target == operation;
                    if ((operation.Parent is not IIncrementOrDecrementOperation) && ((assigned == false) || (assignment is not (ICompoundAssignmentOperation or ICoalesceAssignmentOperation))) && (assigned != SymbolEqualityComparer.Default.Equals(symbol, property.SetMethod)))
                        continue;
                }
                var caller = use.Parent;
                while ((caller != null) && (IsCallable(caller) == false))
                    caller = caller.Parent;
                if ((caller == null) || ((reference == use) && (constructor == false) && (symbol is IMethodSymbol) && (property == null)) || use.Ancestors().TakeWhile(x => x != caller).Any(x => x is AnonymousFunctionExpressionSyntax))
                {
                    _gaps.Add("Indirect reference: " + GetKey(use));
                    continue;
                }
                if (IsUnreachable(model, (property != null) || (symbol is IPropertySymbol) ? expression : reference, caller) || reference.AncestorsAndSelf().OfType<InvocationExpressionSyntax>().Any(i => model.GetSymbolInfo(i).Symbol is IMethodSymbol { IsPartialDefinition: true, PartialImplementationPart: null }))
                    continue;
                foreach (var outer in reference.AncestorsAndSelf().OfType<InvocationExpressionSyntax>())
                {
                    if (model.GetSymbolInfo(outer).Symbol is not IMethodSymbol invoked)
                        continue;
                    if (invoked.GetAttributes().Any(a => a.AttributeClass?.ToDisplayString() == "System.Diagnostics.ConditionalAttribute"))
                        _gaps.Add("Conditional argument needs verification: " + GetKey(outer));
                }
                _edges.Add(new(GetKey(caller), GetLine(reference), reference.SpanStart, reference.Span.End, key, reference.ToString()));
                pendingMethods.Enqueue(caller);
            }
        }

        for (var i = 0; i < trees.Length; ++i)
        {
            if (trees[i].GetRoot().ContainsDirectives)
                CheckInactive(trees[i], otherTrees[i], input);
        }
        return new { targets = _targets, methods = _methods, edges = _edges, entries = _entries, gaps = _gaps };
    }
}
