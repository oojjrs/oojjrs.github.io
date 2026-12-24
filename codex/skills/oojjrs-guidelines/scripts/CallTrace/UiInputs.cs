using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

public sealed partial class Program
{
    private sealed record UiInput(string Operation, string Decision);
    private sealed record UiProof(string Status, string? Method, OwnerSite[] Sites);

    private static UiProof[] InspectUiInputs(Input input, Dictionary<string, SyntaxTree> sources, Func<SyntaxTree, SemanticModel> getModel)
    {
        var methods = sources.Values.Where(tree => !input.Targets.ContainsKey(tree.FilePath))
            .SelectMany(tree => tree.GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>())
            .ToLookup(method => method.Identifier.ValueText);
        return input.UiInputs!.Select(Inspect).ToArray();

        UiProof Inspect(UiInput plan)
        {
            var statement = SyntaxFactory.ParseStatement(plan.Operation.Trim().TrimEnd(';') + ";");
            if (statement.ContainsDiagnostics || statement is not ExpressionStatementSyntax { Expression: InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax access } call })
                return new("notDirect", null, []);
            if (call.DescendantNodes().Any(node => node is AnonymousFunctionExpressionSyntax or ConditionalExpressionSyntax or AssignmentExpressionSyntax or SwitchExpressionSyntax))
                return new("notDirect", null, []);
            var receiver = access.Expression.ToString();
            var name = access.Name.Identifier.ValueText;
            var candidates = new List<MethodDeclarationSyntax>();
            foreach (var method in methods[name])
            {
                var model = getModel(method.SyntaxTree);
                if (model.GetDeclaredSymbol(method) is not IMethodSymbol symbol || symbol.DeclaredAccessibility is not (Accessibility.Public or Accessibility.Internal))
                    continue;
                if (IsUiMethod(symbol, method))
                    continue;
                var type = symbol.ContainingType.ToDisplayString();
                if (!symbol.IsStatic || !(type == receiver || type.EndsWith("." + receiver, StringComparison.Ordinal)))
                    continue;
                var count = call.ArgumentList.Arguments.Count;
                if (symbol.Parameters.Count(p => !p.IsOptional && !p.IsParams) > count || (count > symbol.Parameters.Length && !symbol.Parameters.Any(p => p.IsParams)))
                    continue;
                candidates.Add(method);
            }
            if (candidates.Count != 1)
                return new(candidates.Count == 0 ? "unresolved" : "ambiguous", access.ToString(), candidates.Take(3).Select(Site).ToArray());

            var entry = candidates.Single();
            var sites = new List<OwnerSite> { Site(entry) };
            if (entry.ContainsDiagnostics || (entry.ExpressionBody == null && entry.Body?.Statements.Count is null or 0) || entry.ExpressionBody?.Expression is ThrowExpressionSyntax || entry.Body?.Statements.FirstOrDefault() is ThrowStatementSyntax)
                return new("unresolved", access.ToString(), sites.ToArray());
            if (plan.Decision == "forward")
                return new("verified", access.ToString(), sites.ToArray());
            var visited = new HashSet<MethodDeclarationSyntax>();
            var verified = Prove(entry);
            return new(verified ? "verified" : "missingDecision", access.ToString(), sites.ToArray());

            bool Prove(MethodDeclarationSyntax method)
            {
                if (!visited.Add(method))
                    return false;
                var model = getModel(method.SyntaxTree);
                var body = method.DescendantNodes(n => n == method || n is not (LocalFunctionStatementSyntax or AnonymousFunctionExpressionSyntax)).ToArray();
                foreach (var branch in body.OfType<IfStatementSyntax>())
                {
                    if (plan.Decision == "toggle" && !HasTwoEffects(branch, model))
                        continue;
                    if (plan.Decision == "validity" && !GuardsCurrentInput(branch, method, model))
                        continue;
                    if (plan.Decision == "decision" && (!branch.Condition.DescendantNodesAndSelf().OfType<IdentifierNameSyntax>().Any(x => model.GetSymbolInfo(x).Symbol is IFieldSymbol or IPropertySymbol or IParameterSymbol or IMethodSymbol) || !branch.Statement.DescendantNodesAndSelf().Any(s => s is ExpressionStatementSyntax or ReturnStatementSyntax)))
                        continue;
                    sites.Add(Site(branch));
                    return true;
                }
                foreach (var invocation in body.OfType<InvocationExpressionSyntax>())
                {
                    if (invocation.Parent is not (ExpressionStatementSyntax or ArrowExpressionClauseSyntax or ReturnStatementSyntax))
                        continue;
                    if (model.GetSymbolInfo(invocation).Symbol is not IMethodSymbol callee)
                        continue;
                    if (callee.OriginalDefinition.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not MethodDeclarationSyntax next)
                        continue;
                    if (!sources.ContainsKey(next.SyntaxTree.FilePath) || input.Targets.ContainsKey(next.SyntaxTree.FilePath) || IsUiMethod(callee, next))
                        continue;
                    if (!invocation.ArgumentList.Arguments.Any(arg => model.GetSymbolInfo(arg.Expression).Symbol is IParameterSymbol))
                        continue;
                    var depth = sites.Count;
                    sites.Add(Site(next));
                    if (Prove(next))
                        return true;
                    sites.RemoveRange(depth, sites.Count - depth);
                }
                return false;
            }
        }
    }

    private static bool IsUiMethod(IMethodSymbol symbol, MethodDeclarationSyntax declaration)
    {
        return symbol.ContainingNamespace.ToDisplayString().Split('.').Contains("Ui", StringComparer.OrdinalIgnoreCase)
            || declaration.SyntaxTree.FilePath.Split('/', '\\').Contains("Ui", StringComparer.OrdinalIgnoreCase);
    }

    private static bool HasTwoEffects(IfStatementSyntax branch, SemanticModel model)
    {
        var symbols = branch.Condition.DescendantNodesAndSelf().OfType<IdentifierNameSyntax>().Select(node => model.GetSymbolInfo(node).Symbol).ToArray();
        if (!symbols.Any(s => s is IParameterSymbol) || !symbols.Any(s => s is IFieldSymbol or IPropertySymbol or IMethodSymbol))
            return false;
        var other = branch.Else?.Statement;
        if (other == null && branch.Parent is BlockSyntax block && branch.Statement.DescendantNodesAndSelf().Any(n => n is ReturnStatementSyntax))
            other = block.Statements.FirstOrDefault(s => s.SpanStart > branch.Span.End);
        if (other == null)
            return false;

        var first = Effects(branch.Statement);
        var second = Effects(other);
        return first.Count > 0 && second.Count > 0 && !first.SetEquals(second);

        HashSet<string> Effects(SyntaxNode node)
        {
            return node.DescendantNodesAndSelf().OfType<ExpressionStatementSyntax>()
                .Where(s => s.Expression is InvocationExpressionSyntax or AssignmentExpressionSyntax)
                .Where(s => s.DescendantNodes().OfType<IdentifierNameSyntax>().Any(n => model.GetSymbolInfo(n).Symbol is IParameterSymbol))
                .Select(s => s.Expression.ToString()).ToHashSet();
        }
    }

    private static bool GuardsCurrentInput(IfStatementSyntax branch, MethodDeclarationSyntax method, SemanticModel model)
    {
        var condition = branch.Condition;
        var equality = condition.IsKind(SyntaxKind.EqualsExpression);
        if (condition is not BinaryExpressionSyntax comparison || !(equality || condition.IsKind(SyntaxKind.NotEqualsExpression)))
            return false;
        var a = model.GetSymbolInfo(comparison.Left).Symbol;
        var b = model.GetSymbolInfo(comparison.Right).Symbol;
        if (!((a is IParameterSymbol && b is IPropertySymbol or IFieldSymbol) || (b is IParameterSymbol && a is IPropertySymbol or IFieldSymbol)))
            return false;
        if (branch.Parent != method.Body || branch.Else != null)
            return false;

        var following = method.Body!.Statements.Where(s => s.SpanStart > branch.Span.End).ToArray();
        if (equality)
            return HasEffect(branch.Statement) && !following.Any(HasEffect);
        var exit = branch.Statement is BlockSyntax block ? block.Statements.LastOrDefault() : branch.Statement;
        return exit is ReturnStatementSyntax or ThrowStatementSyntax && !HasEffect(branch.Statement) && following.Any(HasEffect);

        bool HasEffect(StatementSyntax statement)
        {
            return statement.DescendantNodesAndSelf().OfType<ExpressionSyntax>()
                .Where(e => e is AssignmentExpressionSyntax or InvocationExpressionSyntax)
                .Any(e => e.DescendantNodes().OfType<IdentifierNameSyntax>().Any(n => SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(n).Symbol, a is IParameterSymbol ? a : b)));
        }
    }
}
