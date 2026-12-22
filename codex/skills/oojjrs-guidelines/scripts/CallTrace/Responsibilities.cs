using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

public sealed partial class Program
{
    private sealed record OwnerSite(string File, int Line, string Code);
    private sealed record OwnerCandidate(string Type, string Relation, OwnerSite[] State, OwnerSite[] Effects, bool Truncated);

    private static OwnerSite Site(SyntaxNode node)
    {
        var line = node.SyntaxTree.GetText().Lines.GetLineFromPosition(node.SpanStart).ToString().Trim();
        return new(node.SyntaxTree.FilePath, GetLine(node), line.Length > 180 ? line[..180] : line);
    }

    private static object[] Responsibilities(Input input, Dictionary<string, SyntaxTree> sources, List<TypeDeclarationSyntax> types, Dictionary<string, List<SyntaxNode>> names, Func<SyntaxTree, SemanticModel> getModel)
    {
        var results = new List<object>();
        foreach (var (file, ranges) in input.Targets)
        {
            var path = Path.GetFileNameWithoutExtension(file);
            var role = path.Split('.').Last();
            var related = new Dictionary<ISymbol, OwnerSite>(SymbolEqualityComparer.Default);
            var candidates = new Dictionary<ISymbol, string>(SymbolEqualityComparer.Default);
            var callers = new HashSet<OwnerSite>();
            var neighbors = new Dictionary<TypeDeclarationSyntax, OwnerSite>();

            void Include(ITypeSymbol? symbol, SyntaxNode use)
            {
                if (symbol is IArrayTypeSymbol array)
                    symbol = array.ElementType;
                if (symbol is not INamedTypeSymbol type)
                    return;
                if (type.DeclaringSyntaxReferences.Length > 0)
                    related.TryAdd(type.OriginalDefinition, Site(use));
                foreach (var argument in type.TypeArguments.OfType<INamedTypeSymbol>())
                    if (argument.DeclaringSyntaxReferences.Length > 0)
                        related.TryAdd(argument.OriginalDefinition, Site(use));
            }

            if (sources.TryGetValue(file, out var source))
            {
                var model = getModel(source);
                foreach (var node in source.GetRoot().DescendantNodes().OfType<SimpleNameSyntax>())
                {
                    if (!IsChanged(node, ranges) && !node.Ancestors().Any(n => (IsCallable(n) || n is PropertyDeclarationSyntax) && IsChanged(n, ranges)))
                        continue;

                    var symbol = model.GetSymbolInfo(node).Symbol;
                    Include(symbol as ITypeSymbol ?? model.GetTypeInfo(node).Type, node);
                    if (symbol is IMethodSymbol method)
                        Include(method.ContainingType, node);
                }
            }

            if (names.TryGetValue(role, out var uses))
            {
                foreach (var use in uses)
                {
                    if (use.SyntaxTree.FilePath == file)
                        continue;
                    var access = use.Parent is MemberAccessExpressionSyntax member && member.Name == use ? member : use;
                    if ((access.Parent is MemberAccessExpressionSyntax read) && read.Expression == access && ((access.ToString() == path) || access.ToString().EndsWith("." + path, StringComparison.Ordinal)))
                        callers.Add(Site(use));
                    else if (input.Preview && access is MemberAccessExpressionSyntax && use.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault() is { } owner)
                        neighbors.TryAdd(owner, Site(use));
                }
            }

            foreach (var declaration in types)
            {
                if (declaration.SyntaxTree.FilePath == file)
                    continue;
                var name = declaration.Identifier.ValueText;
                var similar = role.Length >= 3 && name.Contains(role, StringComparison.Ordinal) && name != role;
                if (!similar && related.Count == 0 && !neighbors.ContainsKey(declaration))
                    continue;
                if (getModel(declaration.SyntaxTree).GetDeclaredSymbol(declaration) is not INamedTypeSymbol symbol || symbol.TypeKind is not (TypeKind.Class or TypeKind.Struct))
                    continue;
                if (related.TryGetValue(symbol, out var use))
                    candidates[symbol] = "source reference at " + use.Line + " " + use.Code;
                else if (symbol.AllInterfaces.Any(i => related.ContainsKey(i.OriginalDefinition)) || (symbol.BaseType != null && related.ContainsKey(symbol.BaseType.OriginalDefinition)))
                    candidates[symbol] = "implementation candidate";
                else if (neighbors.TryGetValue(declaration, out var neighbor))
                    candidates.TryAdd(symbol, "shared role candidate at " + neighbor.Line + " " + neighbor.Code);
                else if (similar && (input.Preview || related.Count == 0))
                    candidates[symbol] = "name candidate only";
            }

            var owners = new List<OwnerCandidate>();
            foreach (var (symbol, relation) in candidates.OrderByDescending(pair => related.ContainsKey(pair.Key)))
            {
                var state = new HashSet<OwnerSite>();
                var effects = new HashSet<OwnerSite>();
                foreach (var part in symbol.DeclaringSyntaxReferences)
                {
                    if (part.SyntaxTree.FilePath == file || part.GetSyntax() is not TypeDeclarationSyntax type)
                        continue;
                    foreach (var member in type.Members)
                    {
                        if (member is BaseTypeDeclarationSyntax)
                            continue;
                        if (member is BaseFieldDeclarationSyntax or PropertyDeclarationSyntax)
                            state.Add(Site(member));
                        foreach (var node in member.DescendantNodes())
                            if (node is AssignmentExpressionSyntax or InvocationExpressionSyntax or BaseObjectCreationExpressionSyntax or PostfixUnaryExpressionSyntax)
                                effects.Add(Site(node));
                    }
                }
                if (effects.Count == 0)
                    continue;
                owners.Add(new(symbol.ToDisplayString(), relation, state.Take(6).ToArray(), effects.Take(12).ToArray(), state.Count > 6 || effects.Count > 12));
            }

            if (owners.Count > 0 || callers.Count > 0)
            {
                var ranked = owners.OrderByDescending(o => o.Relation.StartsWith("source reference", StringComparison.Ordinal)).ThenByDescending(o => o.State.Length > 0).ToArray();
                results.Add(new { file, callers = callers.Take(6), owners = ranked.Take(6), truncated = callers.Count > 6 || ranked.Length > 6 });
            }
        }
        return results.ToArray();
    }
}
