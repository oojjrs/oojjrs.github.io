using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record Subscription(Edge Handoff, string Parameter, Edge Registration, string Event, Edge Invocation);

    private sealed class Subscriptions(Program graph, Dictionary<string, List<SyntaxNode>> names, Func<SyntaxTree, SemanticModel> getModel, Queue<SyntaxNode> pending)
    {
        private readonly Dictionary<string, bool> _visited = new();
        private readonly Dictionary<string, Method> _sources = new();

        public List<Subscription> Links { get; } = new();

        private void Include(SyntaxNode node)
        {
            var key = GetKey(node);
            if (_sources.ContainsKey(key))
                return;

            var symbol = getModel(node.SyntaxTree).GetDeclaredSymbol(node) ?? throw new InvalidOperationException(key);
            _sources.Add(key, new(symbol.ToDisplayString(), node.SyntaxTree.FilePath, GetLine(node), node.ToString(), symbol.ContainingAssembly.Name));
        }

        public void AddSources()
        {
            foreach (var source in _sources)
                graph._methods.TryAdd(source.Key, source.Value);
        }

        public void Inspect(SyntaxNode caller)
        {
            var model = getModel(caller.SyntaxTree);
            foreach (var argument in caller.DescendantNodes(n => n == caller || IsCallable(n) == false).OfType<ArgumentSyntax>())
            {
                if (argument.Expression is not (SimpleNameSyntax or MemberAccessExpressionSyntax))
                    continue;
                if (model.GetOperation(argument.Expression) is IMethodReferenceOperation reference)
                    Follow(caller, reference);
            }
        }

        public bool Follow(SyntaxNode caller, IOperation? operation)
        {
            if (operation is not IMethodReferenceOperation { Parent: IDelegateCreationOperation { Parent: IArgumentOperation { Parameter: { } parameter, Parent: IInvocationOperation call } } } reference)
                return false;
            if (parameter.Type.TypeKind != TypeKind.Delegate || CallbackTrace.IsLinqArgument(reference))
                return false;

            var id = GetKey(reference.Syntax);
            if (_visited.TryGetValue(id, out var found))
                return found;

            return _visited[id] = Bind(caller, reference, parameter, call);
        }

        private bool Bind(SyntaxNode caller, IMethodReferenceOperation reference, IParameterSymbol parameter, IInvocationOperation call)
        {
            if (Dispatch.IsPolymorphic(call.TargetMethod, call) || Dispatch.IsPolymorphic(reference.Method, reference))
                return false;

            var method = call.TargetMethod.PartialImplementationPart ?? call.TargetMethod;
            if (method.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax() is not MethodDeclarationSyntax receiver)
                return false;
            var model = getModel(receiver.SyntaxTree);
            var declared = model.GetDeclaredSymbol(receiver);
            if (declared == null || parameter.Ordinal >= declared.Parameters.Length)
                return false;

            var local = declared.Parameters[parameter.Ordinal];
            var registrations = new List<(AssignmentExpressionSyntax Site, IEventSymbol Signal)>();
            var unknown = false;
            foreach (var use in receiver.DescendantNodes().OfType<IdentifierNameSyntax>())
            {
                if (use.Identifier.ValueText != local.Name || !SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(use).Symbol, local))
                    continue;
                if (use.Parent is not AssignmentExpressionSyntax site || site.Right != use || !site.IsKind(SyntaxKind.AddAssignmentExpression) || model.GetSymbolInfo(site.Left).Symbol is not IEventSymbol signal)
                {
                    unknown = true;
                    continue;
                }

                if (signal.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax() is not VariableDeclaratorSyntax || site.Ancestors().TakeWhile(n => n != receiver).Any(n => n is AnonymousFunctionExpressionSyntax or LocalFunctionStatementSyntax))
                {
                    graph._gaps.Add("Unresolved event registration: " + GetKey(site));
                    return false;
                }
                if (!IsUnreachable(model, site, receiver))
                    registrations.Add((site, signal));
            }

            if (registrations.Count == 0)
                return false;
            if (unknown || reference.Syntax.Ancestors().TakeWhile(n => n != caller).Any(n => n is AnonymousFunctionExpressionSyntax) || reference.Method.DeclaringSyntaxReferences.SingleOrDefault()?.GetSyntax() is not MethodDeclarationSyntax handler)
            {
                graph._gaps.Add("Unresolved callback forwarding: " + GetKey(reference.Syntax));
                return false;
            }

            var source = getModel(caller.SyntaxTree);
            if (IsUnreachable(source, call.Syntax, caller))
                return true;

            var pass = WithConditions(new(GetKey(caller), GetLine(call.Syntax), call.Syntax.SpanStart, call.Syntax.Span.End, GetKey(receiver), call.Syntax.ToString()), source, call.Syntax, caller);
            var destination = GetKey(handler);
            foreach (var (site, signal) in registrations)
            {
                var attach = WithConditions(new(GetKey(receiver), GetLine(site), site.SpanStart, site.Span.End, destination, site.ToString()), model, site, receiver);
                var count = Links.Count;
                foreach (var (owner, invocation) in graph.EventCalls(signal, site, destination, names.GetValueOrDefault(signal.Name, []), getModel))
                {
                    if (Links.Count >= 160)
                        throw new InvalidOperationException("Subscription paths exceed the review budget. Narrow the change.");
                    Links.Add(new(pass, local.Name, attach, signal.ToDisplayString(), invocation));
                    graph._edges.Add(invocation);
                    pending.Enqueue(owner);
                }
                if (Links.Count == count)
                    graph._gaps.Add("Unresolved event invocation for registration: " + GetKey(site));
            }

            Include(caller);
            Include(receiver);
            Include(handler);
            return true;
        }
    }
}
