using System.Collections.Generic;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record CollectionChange(string File, int Line, string Owner, string Type, string Operation);

    private sealed record Guard(string File, int Line, int Offset, int Declaration, string Kind);

    private sealed record NamedDeclaration(string File, int Line, string Owner, string Name);

    private sealed record SourceSite(string File, int Line);

    private sealed record SecretModel(string File, int Line, string Name, string Entity, SourceSite[] Entities, SourceSite[] Keepers, SourceSite[] Access);

    private sealed record ParameterWrite(string File, int Line, string Owner, string Target, string Input, string? Type);

    private sealed record PrimitiveSlot(string File, int Line, string Owner, string Name, string Type);

    private sealed record KeeperCall(int Line, string Name, string? Type, string? File, int? Start, int? End);

    private sealed record KeeperOperation(string File, int Line, string Owner, string Name, KeeperCall[] Calls);

    private static PrimitiveSlot? Primitive(SyntaxNode node, NamedDeclaration name, SemanticModel model)
    {
        var syntax = node switch
        {
            ParameterSyntax parameter => parameter.Type,
            PropertyDeclarationSyntax property => property.Type,
            VariableDeclaratorSyntax { Parent: VariableDeclarationSyntax { Parent: FieldDeclarationSyntax } field } => field.Type,
            _ => null
        };
        if (syntax == null)
            return null;

        var type = model.GetTypeInfo(syntax).Type;
        if (type is INamedTypeSymbol { OriginalDefinition.SpecialType: SpecialType.System_Nullable_T } nullable)
            type = nullable.TypeArguments[0];
        if (type?.SpecialType is not (>= SpecialType.System_Boolean and <= SpecialType.System_String))
            return null;

        return new(name.File, name.Line, name.Owner, name.Name, syntax.ToString());
    }

    private static KeeperOperation? Keeper(MemberDeclarationSyntax member, SemanticModel model)
    {
        if (member.Parent is not TypeDeclarationSyntax owner || !owner.Identifier.ValueText.EndsWith("Keeper", StringComparison.Ordinal))
            return null;
        var name = member switch
        {
            MethodDeclarationSyntax method => method.Identifier.ValueText,
            ConstructorDeclarationSyntax constructor => constructor.Identifier.ValueText,
            PropertyDeclarationSyntax property when property.ExpressionBody != null || property.AccessorList?.Accessors.Any(a => a.Body != null || a.ExpressionBody != null) == true => property.Identifier.ValueText,
            _ => null
        };
        if (name == null)
            return null;

        KeeperCall Target(InvocationExpressionSyntax call)
        {
            var method = model.GetSymbolInfo(call).Symbol as IMethodSymbol;
            var declaration = method?.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax();
            var lines = declaration?.GetLocation().GetLineSpan();
            return new(GetLine(call), method?.Name ?? call.Expression.ToString(), method?.ContainingType.Name, declaration?.SyntaxTree.FilePath, lines?.StartLinePosition.Line + 1, lines?.EndLinePosition.Line + 1);
        }

        return new(member.SyntaxTree.FilePath, GetLine(member), owner.Identifier.ValueText, name, member.DescendantNodes().OfType<InvocationExpressionSyntax>().Select(Target).ToArray());
    }

    private static IEnumerable<SecretModel> SecretModels(Input input, List<TypeDeclarationSyntax> types, Dictionary<string, List<SyntaxNode>> names)
    {
        foreach (var secret in types.Where(t => t.Identifier.ValueText.EndsWith("Secret", StringComparison.Ordinal) && t.Identifier.ValueText.Length > 6))
        {
            var name = secret.Identifier.ValueText;
            var entity = name[..^6];
            var keeper = entity + "Keeper";
            bool Changed(SyntaxNode node) => input.Targets.TryGetValue(node.SyntaxTree.FilePath, out var ranges) && IsChanged(node, ranges);
            bool Referenced(string token) => names.TryGetValue(token, out var uses) && uses.Any(Changed);
            if (!Changed(secret) && !Referenced(name) && !Referenced(keeper) && !input.Targets.Keys.Select(Path.GetFileNameWithoutExtension).Any(stem => stem == name || stem == entity || stem == keeper))
                continue;

            SourceSite Site(SyntaxNode node) => new(node.SyntaxTree.FilePath, GetLine(node));
            SourceSite[] Candidates(string token) => types.Where(t => t.Identifier.ValueText == token).Select(Site).ToArray();
            var access = types.Where(t => t.Identifier.ValueText == "Keeper" && t.Parent is TypeDeclarationSyntax { Identifier.ValueText: "Hub" })
                .SelectMany(t => t.Members.OfType<PropertyDeclarationSyntax>()).Where(p => p.Identifier.ValueText == entity).Select(Site).ToArray();
            yield return new(secret.SyntaxTree.FilePath, GetLine(secret), name, entity, Candidates(entity), Candidates(keeper), access);
        }
    }

    private static ParameterWrite? ForwardedValue(AssignmentExpressionSyntax assignment, SemanticModel model)
    {
        if (assignment.OperatorToken.Text != "=" || assignment.Right is not IdentifierNameSyntax input || model.GetSymbolInfo(input).Symbol is not IParameterSymbol parameter)
            return null;
        var member = model.GetSymbolInfo(assignment.Left).Symbol;
        if (member is not (IPropertySymbol or IFieldSymbol))
            return null;

        return new(assignment.SyntaxTree.FilePath, GetLine(assignment), member.ContainingType.Name, member.Name, parameter.Name, parameter.Type.Name);
    }

    private static NamedDeclaration? ChangedName(SyntaxNode node, int[][] ranges)
    {
        var identifier = node switch
        {
            BaseTypeDeclarationSyntax type => type.Identifier,
            DelegateDeclarationSyntax type => type.Identifier,
            EnumMemberDeclarationSyntax member => member.Identifier,
            PropertyDeclarationSyntax property => property.Identifier,
            EventDeclarationSyntax member => member.Identifier,
            MethodDeclarationSyntax method => method.Identifier,
            LocalFunctionStatementSyntax function => function.Identifier,
            VariableDeclaratorSyntax variable => variable.Identifier,
            ParameterSyntax parameter => parameter.Identifier,
            SingleVariableDesignationSyntax variable => variable.Identifier,
            ForEachStatementSyntax loop => loop.Identifier,
            _ => default
        };
        if (identifier.RawKind == 0 || identifier.IsMissing || identifier.ValueText == "_")
            return null;

        var line = identifier.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
        if (ranges.Any(r => (r[0] <= line) && (line <= r[1])) == false)
            return null;

        var owner = node.AncestorsAndSelf().OfType<BaseTypeDeclarationSyntax>().FirstOrDefault();
        return new(node.SyntaxTree.FilePath, line, owner?.Identifier.ValueText ?? string.Empty, identifier.ValueText);
    }

    private static bool ChecksAbsence(ExpressionSyntax condition)
    {
        return condition.DescendantNodesAndSelf().Any(n => n is LiteralExpressionSyntax { Token.Text: "null" } or MemberAccessExpressionSyntax { Name.Identifier.ValueText: "HasValue" } or InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "TryGetValue" } });
    }

    private static Guard? DefensiveCheck(SyntaxNode node, int[][] ranges, Func<SyntaxTree, SemanticModel> getModel)
    {
        string kind;
        if (node is InvocationExpressionSyntax call)
        {
            var name = (call.Expression as MemberAccessExpressionSyntax)?.Name ?? call.Expression as SimpleNameSyntax;
            if (name?.Identifier.ValueText == "GetValueOrDefault")
            {
                kind = "fallback";
            }
            else
            {
                if (name == null || name.Identifier.ValueText.StartsWith("ThrowIf", StringComparison.Ordinal) == false)
                    return null;

                var method = getModel(node.SyntaxTree).GetSymbolInfo(call).Symbol as IMethodSymbol;
                if (method != null && (method.IsStatic == false || method.ContainingNamespace.ToDisplayString() != "System" || method.ContainingType.Name.EndsWith("Exception", StringComparison.Ordinal) == false))
                    return null;

                kind = name.Identifier.ValueText;
            }
        }
        else if (node is BinaryExpressionSyntax { OperatorToken.Text: "??", Right: not ThrowExpressionSyntax })
        {
            kind = "fallback";
        }
        else if (node is ConditionalExpressionSyntax { WhenTrue: not ThrowExpressionSyntax, WhenFalse: not ThrowExpressionSyntax } choice && ChecksAbsence(choice.Condition))
        {
            kind = "fallback";
        }
        else if (node is ThrowStatementSyntax { Expression: not null } or ThrowExpressionSyntax)
        {
            kind = "throw";
        }
        else if (node is IfStatementSyntax branch)
        {
            var exit = branch.Statement is BlockSyntax { Statements: [var single] } ? single : branch.Statement;
            if (exit is not (ReturnStatementSyntax or BreakStatementSyntax or ContinueStatementSyntax or YieldStatementSyntax { Expression: null }))
                return null;
            if (IsChanged(branch.Condition, ranges) == false && IsChanged(exit, ranges) == false)
                return null;

            kind = (exit is ReturnStatementSyntax { Expression: not null }) && ChecksAbsence(branch.Condition) ? "fallback" : "exit";
        }
        else
        {
            return null;
        }

        var owner = node.Ancestors().FirstOrDefault(IsCallable);
        return new(node.SyntaxTree.FilePath, GetLine(node), node.SpanStart, owner == null ? 0 : GetLine(owner), kind);
    }

    private static IEnumerable<CollectionChange> CollectionChanges(SemanticModel model, SyntaxNode method, HashSet<ISymbol> storage)
    {
        if (method is ConstructorDeclarationSyntax)
            yield break;

        var clears = new Dictionary<ISymbol, SyntaxNode>(SymbolEqualityComparer.Default);
        foreach (var node in method.DescendantNodes(n => (n == method) || (IsCallable(n) == false)))
        {
            ISymbol member;
            string operation;
            SyntaxNode site;
            if ((node is AssignmentExpressionSyntax assignment) && (model.GetOperation(assignment) is ISimpleAssignmentOperation { IsRef: false } write))
            {
                if (write.Target is not IMemberReferenceOperation target || target.Instance is IInstanceReferenceOperation { ReferenceKind: InstanceReferenceKind.ImplicitReceiver })
                    continue;

                member = target.Member;
                operation = "assign";
                site = assignment;
            }
            else if ((node is InvocationExpressionSyntax call) && (model.GetOperation(call) is IInvocationOperation { Instance: IMemberReferenceOperation receiver } invocation))
            {
                member = receiver.Member;
                if (invocation.TargetMethod.Name == "Clear")
                {
                    clears[member] = call;
                    continue;
                }
                if ((invocation.TargetMethod.Name is not ("Add" or "AddRange" or "TryAdd" or "UnionWith" or "Enqueue" or "Push")) || (clears.Remove(member, out var clear) == false))
                    continue;

                operation = "clear and refill";
                site = clear;
            }
            else
            {
                continue;
            }

            var type = member switch
            {
                IFieldSymbol field => field.Type,
                IPropertySymbol { IsIndexer: false } property => property.Type,
                _ => null
            };
            if ((type == null) || (type.SpecialType == SpecialType.System_String) || (type.IsReferenceType == false))
                continue;
            if ((type is not IArrayTypeSymbol) && (type.OriginalDefinition.SpecialType != SpecialType.System_Collections_Generic_IEnumerable_T) && (type.AllInterfaces.Any(i => i.OriginalDefinition.SpecialType == SpecialType.System_Collections_Generic_IEnumerable_T) == false))
                continue;

            storage.Add(member.OriginalDefinition);
            yield return new(site.SyntaxTree.FilePath, GetLine(site), member.ToDisplayString(), type.ToDisplayString(), operation);
        }
    }

    private sealed class CallbackTrace(Dictionary<string, List<SyntaxNode>> names, Func<SyntaxTree, SemanticModel> getModel)
    {
        private readonly Dictionary<ISymbol, string?> _uses = new(SymbolEqualityComparer.Default);

        public bool HasBoundCallback { get; private set; }

        private static bool IsEnumerable(IMethodSymbol method)
        {
            return (method.ContainingAssembly.Name is "System.Linq" or "System.Core") && (method.ContainingType.ToDisplayString() == "System.Linq.Enumerable");
        }

        public static bool IsLinqArgument(IMethodReferenceOperation method)
        {
            return (method.Parent is IDelegateCreationOperation { Parent: IArgumentOperation { Parent: IInvocationOperation invocation } }) && IsEnumerable(invocation.TargetMethod);
        }

        public string? MethodGroup(SemanticModel model, IOperation? operation)
        {
            if (operation is not IMethodReferenceOperation { Method.IsAsync: false, Syntax: ExpressionSyntax expression, Parent: IDelegateCreationOperation { Parent: IArgumentOperation argument } } reference)
                return null;
            if ((reference.Method.IsStatic == false) && (reference.Instance?.Type?.IsReferenceType != true))
                return null;
            if (argument.Parameter?.OriginalDefinition.Type.TypeKind != TypeKind.Delegate)
                return null;

            var consumer = Consumer(model, expression);
            if ((consumer != null) && (reference.Method.IsStatic == false) && (reference.Instance is not IInstanceReferenceOperation) && IsLinqArgument(reference))
                HasBoundCallback = true;
            return consumer;
        }

        public string? Consumer(SemanticModel model, ExpressionSyntax expression)
        {
            if ((expression is AnonymousFunctionExpressionSyntax { AsyncKeyword.RawKind: not 0 }) || (expression.Parent is not ArgumentSyntax argument) || (argument.Parent?.Parent is not InvocationExpressionSyntax call))
                return null;
            if (model.GetSymbolInfo(call).Symbol is not IMethodSymbol method)
                return null;
            if ((method.ContainingAssembly.Name is "System.Private.CoreLib" or "mscorlib" or "System.Collections") && (method.ContainingType.OriginalDefinition.ToDisplayString() == "System.Collections.Generic.List<T>"))
                return method.Name is "ForEach" or "Exists" or "Find" or "FindAll" or "FindLast" or "FindIndex" or "FindLastIndex" or "TrueForAll" or "RemoveAll" or "ConvertAll" ? "List." + method.Name : null;

            return Follow(model, call, true);
        }

        private string? Follow(SemanticModel model, InvocationExpressionSyntax call, bool allowReturn)
        {
            while ((model.GetSymbolInfo(call).Symbol is IMethodSymbol method) && IsEnumerable(method))
            {
                if (method.Name is "Any" or "All" or "Count" or "LongCount" or "First" or "FirstOrDefault" or "Last" or "LastOrDefault" or "Single" or "SingleOrDefault" or "Aggregate" or "ToArray" or "ToList" or "ToDictionary" or "ToHashSet" or "ToLookup" or "Max" or "Min" or "MaxBy" or "MinBy" or "Sum" or "Average")
                    return "Enumerable." + method.Name;
                if (method.Name is not ("Where" or "Select" or "TakeWhile" or "SkipWhile" or "OrderBy" or "OrderByDescending" or "ThenBy" or "ThenByDescending" or "Take" or "Skip" or "Distinct" or "Reverse"))
                    return null;
                if (call.Parent is CommonForEachStatementSyntax loop && loop.Expression == call)
                    return "foreach";
                if ((call.Parent is MemberAccessExpressionSyntax member) && (member.Expression == call) && (member.Parent is InvocationExpressionSyntax next))
                {
                    call = next;
                    continue;
                }
                if (allowReturn && (call.Parent is ReturnStatementSyntax or ArrowExpressionClauseSyntax))
                    return ReturnedQuery(model, call);

                break;
            }

            return null;
        }

        private string? ReturnedQuery(SemanticModel model, InvocationExpressionSyntax call)
        {
            var declaration = call.Ancestors().FirstOrDefault(n => IsCallable(n) || n is AnonymousFunctionExpressionSyntax);
            if (declaration is not (MethodDeclarationSyntax or PropertyDeclarationSyntax or AccessorDeclarationSyntax))
                return null;
            var owner = model.GetDeclaredSymbol(declaration);
            if (owner is IMethodSymbol { AssociatedSymbol: IPropertySymbol property })
                owner = property;
            if ((owner is not (IMethodSymbol or IPropertySymbol)) || owner.IsVirtual || owner.IsAbstract || owner.IsOverride)
                return null;

            if (_uses.TryGetValue(owner, out var consumers) == false)
            {
                consumers = FindEnumerations(owner);
                _uses.Add(owner, consumers);
            }

            return consumers;
        }

        private string? FindEnumerations(ISymbol owner)
        {
            var sites = new List<string>();
            foreach (var use in names.GetValueOrDefault(owner.Name, []))
            {
                var model = getModel(use.SyntaxTree);
                var expression = use.Parent is MemberAccessExpressionSyntax access && access.Name == use ? access : use;
                var source = expression.Parent is InvocationExpressionSyntax invoke && invoke.Expression == expression ? invoke : expression;
                var info = model.GetSymbolInfo(source);
                if (SymbolEqualityComparer.Default.Equals(GetOriginal(info.Symbol), GetOriginal(owner)) == false)
                {
                    if (info.CandidateSymbols.Any(candidate => SymbolEqualityComparer.Default.Equals(GetOriginal(candidate), GetOriginal(owner))))
                        return null;
                    continue;
                }

                string? consumer = null;
                if ((source.Parent is CommonForEachStatementSyntax loop) && (loop.Expression == source))
                    consumer = "foreach";
                else if ((source.Parent is MemberAccessExpressionSyntax member) && (member.Expression == source) && (member.Parent is InvocationExpressionSyntax next))
                    consumer = Follow(model, next, false);
                if (consumer == null || sites.Count >= 32)
                    return null;
                sites.Add($"{consumer} at {source.SyntaxTree.FilePath}:{GetLine(source)}");
            }

            return sites.Count > 0 ? "enumeration of " + owner.Name + " via " + string.Join(", ", sites) : null;
        }
    }

    private static Edge WithConditions(Edge edge, SemanticModel model, SyntaxNode reference, SyntaxNode caller)
    {
        List<string[]>? conditions = null;
        foreach (var call in reference.AncestorsAndSelf().TakeWhile(node => node != caller).OfType<InvocationExpressionSyntax>())
        {
            if (model.GetSymbolInfo(call).Symbol is not IMethodSymbol invoked)
                continue;
            var symbols = invoked.GetAttributes().Where(a => a.AttributeClass?.ToDisplayString() == "System.Diagnostics.ConditionalAttribute")
                .Select(a => a.ConstructorArguments.Single().Value as string ?? throw new System.InvalidOperationException("Invalid conditional call: " + GetKey(call))).ToArray();
            if (symbols.Length > 0)
                (conditions ??= new()).Add(symbols);
        }

        return conditions == null ? edge : edge with { ConditionalSymbols = conditions.ToArray() };
    }

    private static Edge WithCallbacks(Edge edge, string?[] callbacks)
    {
        if (callbacks.Length == 0)
            return edge;

        var label = callbacks.Any(c => c?.StartsWith("enumeration of ", StringComparison.Ordinal) == true) ? "deferred callback during" : "synchronous callback via";
        return edge with { Call = $"{edge.Call} [conditional {label} {string.Join(" inside ", callbacks)}]" };
    }
}
