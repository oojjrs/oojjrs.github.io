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

public sealed partial class Program
{
    private sealed record Edge(string Caller, int Line, int Offset, int End, string Target, string Call)
    {
        public bool Current { get; init; }
        public int[]? Receivers { get; init; }
        public string[][]? ConditionalSymbols { get; init; }
    }

    private sealed record Input(string[] Files, Dictionary<string, int[][]> Targets, Unit[]? Units, bool HasImplicitUsings, bool SourceOnly, bool Preview, string[]? PrefabFiles, UiInput[]? UiInputs);

    private sealed record Method(string Name, string File, int Line, string Body, string Assembly)
    {
        public bool AutoAccessor { get; init; }
        public bool EmptyOverride { get; init; }
    }

    private sealed record Unit(string Name, string[] Files, string[] References, string[] Dependencies, string[] Defines);

    private readonly HashSet<Edge> _edges = new();
    private readonly HashSet<string> _entries = new();
    private readonly HashSet<string> _gaps = new();
    private readonly Dictionary<string, Method> _methods = new();
    private readonly HashSet<string> _names = new();
    private readonly HashSet<string> _qualifiedNames = new();
    private readonly HashSet<string> _targets = new();

    private static bool CanConstruct(ISymbol symbol, ITypeSymbol? type, Compilation compilation)
    {
        if (symbol is not IMethodSymbol { MethodKind: MethodKind.Constructor, Parameters.Length: 0, DeclaredAccessibility: Accessibility.Public })
            return false;
        var candidate = symbol.ContainingType;
        if (candidate.IsAbstract)
            return false;
        if (type is not ITypeParameterSymbol parameter)
            return true;
        if ((parameter.HasValueTypeConstraint && candidate.IsReferenceType) || (parameter.HasReferenceTypeConstraint && candidate.IsValueType))
            return false;
        if (parameter.HasUnmanagedTypeConstraint && (candidate.IsGenericType == false) && (candidate.IsUnmanagedType == false))
            return false;
        foreach (var constraint in parameter.ConstraintTypes.OfType<INamedTypeSymbol>())
        {
            if ((candidate.IsGenericType == false) && (IsOpenType(constraint) == false))
            {
                if (compilation.HasImplicitConversion(candidate, constraint) == false)
                    return false;
                continue;
            }
            if (constraint.TypeKind == TypeKind.Interface)
            {
                if (candidate.AllInterfaces.Any(i => SymbolEqualityComparer.Default.Equals(i.OriginalDefinition, constraint.OriginalDefinition)) == false)
                    return false;
            }
            else if (constraint.TypeKind == TypeKind.Class)
            {
                var current = candidate;
                while ((current != null) && (SymbolEqualityComparer.Default.Equals(current.OriginalDefinition, constraint.OriginalDefinition) == false))
                    current = current.BaseType;
                if (current == null)
                    return false;
            }
        }
        return true;
    }

    private static IEnumerable<IMethodSymbol> GetCallees(IOperation operation)
    {
        var method = operation switch
        {
            IInvocationOperation call => call.TargetMethod,
            IObjectCreationOperation creation => creation.Constructor,
            IBinaryOperation binary => binary.OperatorMethod,
            IUnaryOperation unary => unary.OperatorMethod,
            IIncrementOrDecrementOperation increment => increment.OperatorMethod,
            ICompoundAssignmentOperation compound => compound.OperatorMethod,
            IConversionOperation conversion => conversion.OperatorMethod,
            IEventAssignmentOperation { EventReference: IEventReferenceOperation reference } change when reference.Event.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax() is not VariableDeclaratorSyntax => change.Adds ? reference.Event.AddMethod : reference.Event.RemoveMethod,
            _ => null
        };
        if (operation is ICompoundAssignmentOperation assignmentOperation)
        {
            if (assignmentOperation.InConversion.MethodSymbol is IMethodSymbol input)
                yield return input;
            if (assignmentOperation.OutConversion.MethodSymbol is IMethodSymbol output)
                yield return output;
        }
        if (method != null)
        {
            yield return method;
        }
        else if (operation is IPropertyReferenceOperation access)
        {
            while (operation.Parent is ITupleOperation or IParenthesizedOperation)
                operation = operation.Parent;
            var assignment = operation.Parent as IAssignmentOperation;
            var assigned = assignment?.Target == operation;
            if (((assigned == false) || (assignment is ICompoundAssignmentOperation or ICoalesceAssignmentOperation) || access.Property.ReturnsByRef) && (access.Property.GetMethod != null))
                yield return access.Property.GetMethod;
            if ((assigned || (operation.Parent is IIncrementOrDecrementOperation)) && (access.Property.SetMethod != null))
                yield return access.Property.SetMethod;
        }
    }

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

    private static bool HasInstanceInitializer(INamedTypeSymbol type)
    {
        foreach (var member in type.GetMembers())
        {
            if (member.IsStatic || (member is not (IFieldSymbol or IPropertySymbol or IEventSymbol)))
                continue;
            if (member.DeclaringSyntaxReferences.Any(r => r.GetSyntax() is VariableDeclaratorSyntax { Initializer: not null } or PropertyDeclarationSyntax { Initializer: not null }))
                return true;
        }
        return false;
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

    private static bool IsOpenType(ITypeSymbol type)
    {
        var types = new Stack<ITypeSymbol>();
        types.Push(type);
        while (types.TryPop(out var current))
        {
            if (current.TypeKind is TypeKind.TypeParameter or TypeKind.Error)
                return true;
            if (current is IArrayTypeSymbol array)
                types.Push(array.ElementType);
            if (current is INamedTypeSymbol named)
            {
                if (named.ContainingType != null)
                    types.Push(named.ContainingType);
                foreach (var argument in named.TypeArguments)
                    types.Push(argument);
            }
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
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        var trees = new Dictionary<string, SyntaxTree>();
        var editorTrees = new Dictionary<string, SyntaxTree>();
        foreach (var unit in input.Units ?? [new Unit("Trace", input.Files, [], [], [])])
        {
            var editor = CSharpParseOptions.Default.WithPreprocessorSymbols(unit.Defines);
            var normal = editor.WithPreprocessorSymbols(unit.Defines.Where(d => (d != "UNITY_EDITOR") && (d.StartsWith("UNITY_EDITOR_", StringComparison.Ordinal) == false)));
            foreach (var file in unit.Files)
            {
                trees.Add(file, CSharpSyntaxTree.ParseText(ReadSource(file), normal, file));
                editorTrees.Add(file, input.Units == null ? trees[file] : CSharpSyntaxTree.ParseText(trees[file].GetText(), editor, file));
            }
        }

        Console.WriteLine(JsonSerializer.Serialize(new { normal = new Program().Trace(input, trees, editorTrees), unity = input.Units == null ? null : new Program().Trace(input, editorTrees, trees) }));
    }

    private static string ReadSource(string file)
    {
        try
        {
            return File.ReadAllText(file, new UTF8Encoding(false, true));
        }
        catch (DecoderFallbackException)
        {
            return File.ReadAllText(file, Encoding.GetEncoding(949, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback));
        }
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

    private static InvocationExpressionSyntax? EventInvocation(SyntaxNode name)
    {
        SyntaxNode access = name.Parent is MemberAccessExpressionSyntax member && member.Name == name ? member : name;
        if (access.Parent is InvocationExpressionSyntax direct && direct.Expression == access)
            return direct;
        if (access.Parent is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Invoke", Parent: InvocationExpressionSyntax invoke })
            return invoke;
        if (access.Parent is ConditionalAccessExpressionSyntax { WhenNotNull: InvocationExpressionSyntax { Expression: MemberBindingExpressionSyntax { Name.Identifier.ValueText: "Invoke" } } conditional })
            return conditional;
        return null;
    }

    private IEnumerable<(SyntaxNode Owner, Edge Invocation)> EventCalls(IEventSymbol signal, SyntaxNode registration, string key, IEnumerable<SyntaxNode> references, Func<SyntaxTree, SemanticModel> getModel)
    {
        foreach (var use in references)
        {
            var model = getModel(use.SyntaxTree);
            if (SymbolEqualityComparer.Default.Equals(GetOriginal(model.GetSymbolInfo(use).Symbol), GetOriginal(signal)) == false)
                continue;
            if (use.Ancestors().OfType<AssignmentExpressionSyntax>().Any(a => a.Left.Span.Contains(use.Span) && (a.IsKind(SyntaxKind.AddAssignmentExpression) || a.IsKind(SyntaxKind.SubtractAssignmentExpression))))
                continue;
            var call = EventInvocation(use);
            var owner = use.Ancestors().FirstOrDefault(IsCallable);
            if (call == null || owner == null || use.Ancestors().TakeWhile(x => x != owner).Any(x => x is AnonymousFunctionExpressionSyntax))
            {
                _gaps.Add("Unresolved event invocation: " + GetKey(use));
                continue;
            }
            if (IsUnreachable(model, call, owner))
                continue;
            var site = call.Parent is ConditionalAccessExpressionSyntax conditional ? (SyntaxNode)conditional : call;
            var edge = new Edge(GetKey(owner), GetLine(site), site.SpanStart, site.Span.End, key, $"{site} [possible subscription {GetKey(registration)}: {registration}]");
            yield return (owner, WithConditions(edge, model, site, owner));
        }
    }

    private object Trace(Input input, Dictionary<string, SyntaxTree> sources, Dictionary<string, SyntaxTree> otherTrees)
    {
        var trees = sources.Values;
        var assemblies = new Dictionary<string, CSharpCompilation>();
        var owners = new Dictionary<SyntaxTree, CSharpCompilation>();
        var references = new Dictionary<string, MetadataReference>();
        foreach (var unit in input.Units ?? [new Unit("Trace", input.Files, ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator), [], [])])
        {
            var imports = new List<MetadataReference>();
            foreach (var file in unit.References)
            {
                if (references.TryGetValue(file, out var metadata) == false)
                    references[file] = metadata = MetadataReference.CreateFromFile(file);
                imports.Add(metadata);
            }
            foreach (var dependency in unit.Dependencies)
                imports.Add(assemblies[dependency].ToMetadataReference());

            var assembly = CSharpCompilation.Create(unit.Name, unit.Files.Select(file => sources[file]), imports, new CSharpCompilationOptions(input.Units == null ? OutputKind.ConsoleApplication : OutputKind.DynamicallyLinkedLibrary));
            if (input.HasImplicitUsings)
                assembly = assembly.AddSyntaxTrees(CSharpSyntaxTree.ParseText("global using System; global using System.Collections.Generic; global using System.IO; global using System.Linq; global using System.Net.Http; global using System.Threading; global using System.Threading.Tasks;"));
            assemblies.Add(unit.Name, assembly);
            foreach (var file in unit.Files)
                owners.Add(sources[file], assembly);
        }
        var outgoingMethods = new Queue<(SyntaxNode Node, bool CallbacksOnly)>();
        var pendingMethods = new Queue<SyntaxNode>();
        var models = new Dictionary<SyntaxTree, SemanticModel>();
        SemanticModel GetModel(SyntaxTree tree)
        {
            if (models.TryGetValue(tree, out var model) == false)
                models[tree] = model = owners[tree].GetSemanticModel(tree);
            return model;
        }

        if (input.Preview && input.UiInputs != null)
            return InspectUiInputs(input, sources, GetModel);

        var collections = new HashSet<CollectionChange>();
        var conversions = new List<Conversion>();
        var guards = new List<Guard>();
        var declarations = new List<NamedDeclaration>();
        var writes = new List<ParameterWrite>();
        var primitiveSlots = new List<PrimitiveSlot>();
        var keeperOperations = new List<KeeperOperation>();
        var presentation = new List<Presentation>();
        var storage = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        var names = new Dictionary<string, List<SyntaxNode>>();
        var callbackTrace = new CallbackTrace(names, GetModel);
        var creations = new List<SyntaxNode>();
        var types = new List<TypeDeclarationSyntax>();
        var dispatch = new Lazy<Dispatch>(() => new Dispatch(types.Select(t => GetModel(t.SyntaxTree).GetDeclaredSymbol(t)).OfType<INamedTypeSymbol>()));
        foreach (var tree in trees)
        {
            input.Targets.TryGetValue(tree.FilePath, out var ranges);
            foreach (var node in tree.GetRoot().DescendantNodes())
            {
                if ((ranges != null) && IsChanged(node, ranges))
                {
                    if (ChangedName(node, ranges) is { } entry)
                    {
                        if (input.Preview == false)
                            declarations.Add(entry);
                        if (node is ParameterSyntax or PropertyDeclarationSyntax or VariableDeclaratorSyntax && Primitive(node, entry, GetModel(tree)) is { } slot)
                            primitiveSlots.Add(slot);
                    }
                    if (node is MemberDeclarationSyntax member && Keeper(member, GetModel(tree)) is { } operation)
                        keeperOperations.Add(operation);
                    if (node is AssignmentExpressionSyntax assignment && ForwardedValue(assignment, GetModel(tree)) is { } write)
                        writes.Add(write);
                    if ((input.Preview == false) && (DefensiveCheck(node, ranges, GetModel) is { } guard))
                        guards.Add(guard);
                    if ((input.Preview == false) && (node is InvocationExpressionSyntax call))
                    {
                        var model = GetModel(tree);
                        if (EnumConversion(model, call, GetModel) is { } conversion)
                            conversions.Add(conversion);
                        if (DirectPresentation(model, call) is { } action)
                            presentation.Add(action);
                    }
                    if (IsCallable(node))
                    {
                        _targets.Add(GetKey(node));
                        collections.UnionWith(CollectionChanges(GetModel(tree), node, storage));
                        pendingMethods.Enqueue(node);
                        outgoingMethods.Enqueue((node, input.Units == null));
                    }
                    else if (node is BaseMethodDeclarationSyntax or IndexerDeclarationSyntax or GlobalStatementSyntax or PrimaryConstructorBaseTypeSyntax or ParameterListSyntax { Parent: ClassDeclarationSyntax or StructDeclarationSyntax })
                    {
                        _gaps.Add("Unsupported changed executable: " + GetKey(node));
                    }
                }

                if (node is TypeDeclarationSyntax declaration)
                    types.Add(declaration);
                if (node is BaseObjectCreationExpressionSyntax or ConstructorInitializerSyntax)
                    creations.Add(node);
                if (node is not SimpleNameSyntax name)
                    continue;
                if (names.TryGetValue(name.Identifier.ValueText, out var uses) == false)
                    names[name.Identifier.ValueText] = uses = new();
                uses.Add(node);
            }
        }

        var secretModels = SecretModels(input, types, names).ToArray();
        var responsibilities = Responsibilities(input, sources, types, names, GetModel);
        var prefabFacts = PrefabFacts(input, sources, GetModel);
        if (input.Preview)
            return new { responsibilities, prefabFacts, secretModels, writes, primitiveSlots, keeperOperations };

        var consumers = TraceConsumers(storage, names, GetModel);
        if (input.SourceOnly)
            return new { conversions, guards, declarations, presentation, secretModels, writes, primitiveSlots, keeperOperations, prefabFacts, collections, consumers, responsibilities };

        var subscriptions = new Subscriptions(this, names, GetModel, pendingMethods);
        foreach (var changed in pendingMethods.ToArray())
            subscriptions.Inspect(changed);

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
                if ((input.Units != null) && HasInstanceInitializer(symbol.ContainingType))
                    _gaps.Add("Unresolved instance initializer: " + key);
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
            var memberName = property?.Name ?? symbol.Name;
            var name = constructor ? symbol.ContainingType.Name : memberName.Split('.').Last();
            var explicitImplementation = memberName != name;
            if (symbol.IsStatic)
                _qualifiedNames.Add(symbol.ContainingType.Name + "." + name);
            else if (explicitImplementation || (symbol.DeclaredAccessibility != Accessibility.Private))
                _names.Add(name);
            if (IsEntry(symbol, owners[target.SyntaxTree]))
                _entries.Add(key);
            _methods[key] = new(symbol.ToDisplayString(), target.SyntaxTree.FilePath, GetLine(target), target.ToString(), symbol.ContainingAssembly.Name)
            {
                AutoAccessor = property != null && target is AccessorDeclarationSyntax { Body: null, ExpressionBody: null }
                    && property.ContainingType.GetMembers().OfType<IFieldSymbol>().Any(field => field.IsImplicitlyDeclared && SymbolEqualityComparer.Default.Equals(field.AssociatedSymbol, property)),
                EmptyOverride = symbol.IsOverride && target is MethodDeclarationSyntax { Body.Statements.Count: 0, ExpressionBody: null }
            };
            if (target.ContainsDiagnostics || symbol.IsAbstract || (symbol.ContainingType.TypeKind == TypeKind.Interface))
                _gaps.Add("Unresolved dispatch or syntax: " + key);

            foreach (var use in constructor ? creations : names.GetValueOrDefault(name, []))
            {
                var model = GetModel(use.SyntaxTree);
                if ((explicitImplementation == false) && (symbol.DeclaredAccessibility == Accessibility.Private) && ((owners[use.SyntaxTree] != owners[target.SyntaxTree]) || (model.IsAccessible(use.SpanStart, symbol) == false)))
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
                if (input.Units != null || symbol.IsStatic == false)
                {
                    if (model.GetOperation(expression) switch
                    {
                        ITypeParameterObjectCreationOperation generic => CanConstruct(symbol, generic.Type, model.Compilation),
                        IDynamicObjectCreationOperation creation => (symbol is IMethodSymbol { MethodKind: MethodKind.Constructor } initializer) && SymbolEqualityComparer.Default.Equals(creation.Type?.OriginalDefinition, symbol.ContainingType) && (creation.Arguments.Length >= initializer.Parameters.Count(p => (p.IsOptional == false) && (p.IsParams == false))) && ((creation.Arguments.Length <= initializer.Parameters.Length) || initializer.Parameters.Any(p => p.IsParams)),
                        IDynamicMemberReferenceOperation or IDynamicIndexerAccessOperation or IDynamicInvocationOperation => true,
                        _ => false
                    })
                    {
                        _gaps.Add("Unresolved dynamic caller: " + GetKey(expression));
                        continue;
                    }
                }
                var info = model.GetSymbolInfo(reference);
                var matches = SymbolEqualityComparer.Default.Equals(GetOriginal(info.Symbol), GetOriginal(property ?? symbol));
                if (info.Symbol is { IsStatic: false } referenced && (referenced.IsVirtual || referenced.IsAbstract || referenced.IsOverride || (referenced.ContainingType?.TypeKind == TypeKind.Interface)) && (symbol.IsStatic == false))
                    matches = dispatch.Value.Reaches(referenced, symbol, model.GetOperation((SyntaxNode?)call ?? expression));
                if (matches == false)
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
                if ((reference == use) && (symbol is IMethodSymbol) && (property == null) && (expression.Parent is AssignmentExpressionSyntax subscription) && (subscription.Right == expression) && (subscription.IsKind(SyntaxKind.AddAssignmentExpression) || subscription.IsKind(SyntaxKind.SubtractAssignmentExpression)) && (model.GetSymbolInfo(subscription.Left).Symbol is IEventSymbol signal) && (signal.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax() is VariableDeclaratorSyntax))
                {
                    if (subscription.IsKind(SyntaxKind.AddAssignmentExpression))
                    {
                        foreach (var (owner, invocationSite) in EventCalls(signal, subscription, key, names.GetValueOrDefault(signal.Name, []), GetModel))
                        {
                            _edges.Add(invocationSite);
                            pendingMethods.Enqueue(owner);
                        }
                    }
                    continue;
                }
                var callbacks = use.Ancestors().TakeWhile(x => x != caller).OfType<AnonymousFunctionExpressionSyntax>().Select(x => callbackTrace.Consumer(model, x)).ToArray();
                if ((reference == use) && (constructor == false) && (symbol is IMethodSymbol) && (property == null))
                {
                    var operation = model.GetOperation(expression);
                    if (caller != null && subscriptions.Follow(caller, operation))
                        continue;
                    callbacks = callbacks.Prepend(callbackTrace.MethodGroup(model, operation)).ToArray();
                    reference = expression;
                }
                if ((caller == null) || callbacks.Contains(null))
                {
                    _gaps.Add("Indirect reference: " + GetKey(use));
                    continue;
                }
                if (IsUnreachable(model, (property != null) || (symbol is IPropertySymbol) ? expression : reference, caller) || reference.AncestorsAndSelf().OfType<InvocationExpressionSyntax>().Any(i => model.GetSymbolInfo(i).Symbol is IMethodSymbol { IsPartialDefinition: true, PartialImplementationPart: null }))
                    continue;
                var edge = dispatch.Value.Link(caller, reference, key, symbol, info.Symbol, model.GetOperation((SyntaxNode?)call ?? expression));
                _edges.Add(WithConditions(WithCallbacks(edge, callbacks), model, reference, caller));
                pendingMethods.Enqueue(caller);
            }
        }

        subscriptions.AddSources();
        var calls = new HashSet<Edge>();
        var boundaries = new HashSet<Edge>();
        var expandedKeys = new HashSet<string>();
        while (outgoingMethods.TryDequeue(out var pending))
        {
            var (caller, callbacksOnly) = pending;
            var key = GetKey(caller);
            if ((callbacksOnly == false) && (expandedKeys.Add(key) == false))
                continue;
            if (expandedKeys.Count > 100)
                throw new InvalidOperationException("Callee graph exceeds the review budget. Narrow the change.");

            var model = GetModel(caller.SyntaxTree);
            var root = model.GetOperation(caller is PropertyDeclarationSyntax { ExpressionBody: not null } property ? property.ExpressionBody.Expression : caller);
            if (caller is PropertyDeclarationSyntax)
            {
                while (root?.Parent != null)
                    root = root.Parent;
            }
            if (root == null)
            {
                if ((callbacksOnly == false) && (caller is not AccessorDeclarationSyntax { Body: null, ExpressionBody: null }))
                    _gaps.Add("No operation for " + key);
                continue;
            }

            var pendingOperations = new Stack<IOperation>();
            if (callbacksOnly)
            {
                foreach (var reference in root.DescendantsAndSelf().OfType<IMethodReferenceOperation>())
                {
                    if (CallbackTrace.IsLinqArgument(reference) && (reference.Syntax.Ancestors().FirstOrDefault(IsCallable) == caller))
                        pendingOperations.Push(reference);
                }
            }
            else
                pendingOperations.Push(root);
            while (pendingOperations.TryPop(out var operation))
            {
                if ((operation != root) && (operation is ILocalFunctionOperation or INameOfOperation))
                    continue;
                var site = operation.Syntax;
                if ((operation.Type?.TypeKind == TypeKind.Dynamic) || (operation is IInvalidOperation or ITypeParameterObjectCreationOperation or IDynamicInvocationOperation or IDynamicObjectCreationOperation or IDynamicMemberReferenceOperation or IDynamicIndexerAccessOperation or IFunctionPointerInvocationOperation) || ((operation is IAnonymousFunctionOperation) && ((site is not AnonymousFunctionExpressionSyntax lambda) || (callbackTrace.Consumer(model, lambda) == null))))
                {
                    _gaps.Add("Unresolved outgoing call: " + GetKey(site));
                    continue;
                }
                if (callbacksOnly == false)
                {
                    foreach (var child in operation.ChildOperations)
                        pendingOperations.Push(child);
                }
                var consumer = callbackTrace.MethodGroup(model, operation);
                if (consumer == null && operation is IMethodReferenceOperation unresolved && CallbackTrace.IsLinqArgument(unresolved))
                {
                    _gaps.Add("Unresolved LINQ callback: " + GetKey(site));
                    continue;
                }
                var callees = consumer != null && operation is IMethodReferenceOperation group ? [group.Method] : GetCallees(operation);
                foreach (var invoked in callees)
                {
                    if ((calls.Count + boundaries.Count) >= 160)
                        throw new InvalidOperationException("Callee edge limit reached.");
                    var method = (IMethodSymbol)GetOriginal(invoked)!;
                    if (IsUnreachable(model, site, caller))
                        continue;
                    if (method.MethodKind == MethodKind.DelegateInvoke)
                    {
                        _gaps.Add("Indirect invocation: " + GetKey(site));
                        continue;
                    }
                    var implementations = Dispatch.IsPolymorphic(invoked, operation) ? dispatch.Value.Resolve(invoked, operation).Distinct<IMethodSymbol>(SymbolEqualityComparer.Default).ToArray() : [method];
                    if (implementations.Length == 0)
                        _gaps.Add("Unresolved virtual dispatch: " + GetKey(site));
                    foreach (var implementation in implementations)
                    {
                        if ((calls.Count + boundaries.Count) >= 160)
                            throw new InvalidOperationException("Callee edge limit reached.");
                        method = implementation;
                        if (assemblies.ContainsKey(method.ContainingAssembly.Name) == false)
                        {
                            var boundary = new Edge(key, GetLine(site), site.SpanStart, site.Span.End, method.ContainingAssembly.Name + "/" + method.ToDisplayString(), site.ToString());
                            boundaries.Add(WithConditions(consumer == null ? boundary : WithCallbacks(boundary, [consumer]), model, site, caller));
                            continue;
                        }
                        method = method.PartialImplementationPart ?? method;
                        if ((method.MethodKind == MethodKind.Constructor) && (method.IsImplicitlyDeclared || HasInstanceInitializer(method.ContainingType)))
                        {
                            _gaps.Add("Unresolved project initialization: " + GetKey(site));
                            continue;
                        }
                        var target = method.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax();
                        if (target is ArrowExpressionClauseSyntax { Parent: PropertyDeclarationSyntax declaration })
                            target = declaration;
                        if ((target == null) || (IsCallable(target) == false) || method.GetAttributes().Any(a => a.AttributeClass?.ToDisplayString() == "System.Diagnostics.ConditionalAttribute"))
                        {
                            _gaps.Add("Unresolved project dispatch: " + GetKey(site));
                            continue;
                        }
                        var destination = GetKey(target);
                        _methods.TryAdd(destination, new(method.ToDisplayString(), target.SyntaxTree.FilePath, GetLine(target), target.ToString(), method.ContainingAssembly.Name));
                        var callbacks = site.Ancestors().TakeWhile(x => x != caller).OfType<AnonymousFunctionExpressionSyntax>().Select(x => callbackTrace.Consumer(model, x)).ToArray();
                        if (consumer != null)
                            callbacks = callbacks.Prepend(consumer).ToArray();
                        if (callbacks.Contains(null))
                        {
                            _gaps.Add("Unresolved outgoing call: " + GetKey(site));
                            continue;
                        }
                        var edge = new Edge(key, GetLine(site), site.SpanStart, site.Span.End, destination, site.ToString());
                        calls.Add(WithConditions(WithCallbacks(edge, callbacks), model, site, caller));
                        outgoingMethods.Enqueue((target, false));
                    }
                }
            }
        }

        foreach (var tree in trees)
        {
            if (tree.GetRoot().ContainsDirectives)
                CheckInactive(tree, otherTrees[tree.FilePath], input);
        }
        return new { conversions, guards, declarations, presentation, secretModels, writes, primitiveSlots, keeperOperations, prefabFacts, collections, consumers, responsibilities, calls, boundaries, subscriptions = subscriptions.Links, boundCallbacks = callbackTrace.HasBoundCallback, targets = _targets, methods = _methods, edges = _edges, entries = _entries, gaps = _gaps };
    }
}
