using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record PrefabEvent(string Name, string Type, int Line);

    private static string PrefabType(ITypeSymbol type)
    {
        return type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat
            .WithGlobalNamespaceStyle(SymbolDisplayGlobalNamespaceStyle.Omitted)
            .WithMiscellaneousOptions(SymbolDisplayMiscellaneousOptions.EscapeKeywordIdentifiers));
    }

    private static string? PrefabContract(IMethodSymbol method)
    {
        if (method.ExplicitInterfaceImplementations.FirstOrDefault() is { } implementation)
            return PrefabType(implementation.ContainingType);
        var type = method.ContainingType;
        foreach (var contract in type.AllInterfaces)
        {
            foreach (var member in contract.GetMembers(method.Name).OfType<IMethodSymbol>())
            {
                if (SymbolEqualityComparer.Default.Equals(type.FindImplementationForInterfaceMember(member), method))
                    return PrefabType(contract);
            }
        }
        return null;
    }

    private static string PrefabScope(IOperation? receiver, SemanticModel model)
    {
        while (receiver is IConversionOperation conversion)
            receiver = conversion.Operand;
        if (receiver is IConditionalAccessInstanceOperation conditional)
        {
            var parent = conditional.Parent;
            while (parent != null && parent is not IConditionalAccessOperation)
                parent = parent.Parent;
            receiver = (parent as IConditionalAccessOperation)?.Operation;
        }
        if (receiver is IArrayElementReferenceOperation element)
            receiver = element.ArrayReference;
        if (receiver is ILocalReferenceOperation reference && reference.Local.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is VariableDeclaratorSyntax { Initializer: { } initializer })
        {
            receiver = model.GetOperation(initializer.Value);
        }
        static bool Self(IOperation? instance)
        {
            return instance is IInstanceReferenceOperation or IPropertyReferenceOperation { Property.Name: "gameObject" or "transform", Instance: IInstanceReferenceOperation };
        }

        if (Self(receiver))
            return "self";
        if (receiver is not IInvocationOperation lookup || lookup.TargetMethod.ContainingNamespace.ToDisplayString() != "UnityEngine" || !Self(lookup.Instance))
            return "other";
        return lookup.TargetMethod.Name switch
        {
            "GetComponent" or "GetComponents" => "self",
            "GetComponentInParent" or "GetComponentsInParent" => "parent",
            "GetComponentInChildren" or "GetComponentsInChildren" => "child",
            _ => "other"
        };
    }

    private static object[] PrefabFacts(Input input, Dictionary<string, SyntaxTree> sources, Func<SyntaxTree, SemanticModel> getModel)
    {
        bool Changed(SyntaxNode declaration)
        {
            return input.Targets.TryGetValue(declaration.SyntaxTree.FilePath, out var ranges) && IsChanged(declaration, ranges);
        }

        IEnumerable<object> Fields(INamedTypeSymbol component)
        {
            for (var type = component; type != null; type = type.BaseType)
            {
                foreach (var field in type.GetMembers().OfType<IFieldSymbol>())
                {
                    if (field.IsStatic || field.IsReadOnly || field.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not VariableDeclaratorSyntax variable)
                        continue;
                    var attributes = field.GetAttributes();
                    var incomplete = MissingUnity(getModel(variable.SyntaxTree));
                    bool Attribute(AttributeData attribute, string name)
                    {
                        var symbol = attribute.AttributeClass;
                        return symbol?.ToDisplayString() == name || (incomplete && symbol?.TypeKind == TypeKind.Error && symbol.Name == name.Split('.').Last().Replace("Attribute", ""));
                    }
                    if (attributes.Any(a => a.AttributeClass?.ToDisplayString() == "System.NonSerializedAttribute"))
                        continue;
                    if (field.DeclaredAccessibility != Accessibility.Public && !attributes.Any(a => Attribute(a, "UnityEngine.SerializeField") || Attribute(a, "UnityEngine.SerializeReference")))
                        continue;
                    var former = attributes.Where(a => Attribute(a, "UnityEngine.Serialization.FormerlySerializedAsAttribute"))
                        .Where(a => a.ConstructorArguments.Length == 1).Select(a => a.ConstructorArguments[0].Value).OfType<string>().ToArray();
                    var fieldType = incomplete && field.Type is { TypeKind: TypeKind.Error, Name: "RectTransform" } ? "UnityEngine.RectTransform" : PrefabType(field.Type);
                    yield return new { field.Name, Type = fieldType, Line = GetLine(variable), Former = former, Changed = Changed(variable.FirstAncestorOrSelf<FieldDeclarationSyntax>()!) };
                }
            }
        }

        static IEnumerable<SyntaxNode> Body(SyntaxNode declaration)
        {
            return declaration.DescendantNodes(node => node is not (AnonymousFunctionExpressionSyntax or LocalFunctionStatementSyntax));
        }

        IEnumerable<PrefabEvent> Raised(SyntaxNode declaration)
        {
            var model = getModel(declaration.SyntaxTree);
            foreach (var name in Body(declaration).OfType<IdentifierNameSyntax>())
            {
                if (EventInvocation(name) is { } invocation && model.GetSymbolInfo(name).Symbol is IEventSymbol signal)
                    yield return new(signal.Name, PrefabType(signal.ContainingType), GetLine(invocation));
            }
        }

        IEnumerable<PrefabEvent> Subscribed(SyntaxNode declaration)
        {
            var model = getModel(declaration.SyntaxTree);
            foreach (var assignment in Body(declaration).OfType<AssignmentExpressionSyntax>())
            {
                if (assignment.IsKind(SyntaxKind.AddAssignmentExpression) && model.GetSymbolInfo(assignment.Left).Symbol is IEventSymbol signal)
                    yield return new(signal.Name, PrefabType(signal.ContainingType), GetLine(assignment));
            }
        }

        bool MissingUnity(SemanticModel model)
        {
            return input.SourceOnly && model.Compilation.GetTypeByMetadataName("UnityEngine.MonoBehaviour") == null;
        }

        INamedTypeSymbol? Lookup(SemanticModel model, ExpressionSyntax expression, out string scope)
        {
            scope = "other";
            if (expression is IdentifierNameSyntax local && model.GetSymbolInfo(local).Symbol is ILocalSymbol variable &&
                variable.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is VariableDeclaratorSyntax { Initializer: { } initializer })
                expression = initializer.Value;
            if (expression is not InvocationExpressionSyntax { Expression: GenericNameSyntax generic } || generic.TypeArgumentList.Arguments.Count != 1)
                return null;
            scope = generic.Identifier.ValueText switch
            {
                "GetComponent" => "self",
                "GetComponentInParent" => "parent",
                "GetComponents" => "all",
                _ => "other"
            };
            if (scope == "other" || model.GetSymbolInfo(expression).Symbol != null)
                return null;
            return model.GetTypeInfo(generic.TypeArgumentList.Arguments[0]).Type as INamedTypeSymbol;
        }

        object Inspect(IMethodSymbol method, MethodDeclarationSyntax declaration)
        {
            var model = getModel(declaration.SyntaxTree);
            var collects = new HashSet<string>();
            var calls = new List<object>();
            var events = Raised(declaration).ToHashSet();
            var listens = Subscribed(declaration).ToHashSet();
            foreach (var node in Body(declaration))
            {
                if (node is AssignmentExpressionSyntax assignment && assignment.IsKind(SyntaxKind.SimpleAssignmentExpression) &&
                    model.GetConstantValue(assignment.Right) is { HasValue: true, Value: true } &&
                    model.GetSymbolInfo(assignment.Left).Symbol is IPropertySymbol { SetMethod: { } setter } &&
                    setter.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is AccessorDeclarationSyntax accessor)
                    listens.UnionWith(Subscribed(accessor));

                if (node is not InvocationExpressionSyntax invocation)
                    continue;
                var code = invocation.ToString();
                if (code.Length > 180)
                    code = code[..180];
                if (model.GetOperation(invocation) is not IInvocationOperation call)
                {
                    if (!MissingUnity(model))
                        continue;
                    if (Lookup(model, invocation, out var mode) is { } collected && mode == "all")
                        collects.Add(PrefabType(collected));
                    if (invocation.Expression is not MemberAccessExpressionSyntax member)
                        continue;
                    var owner = Lookup(model, member.Expression, out var scope);
                    if (owner == null && model.GetSymbolInfo(member.Expression).Symbol is INamedTypeSymbol container)
                        owner = container;
                    if (owner == null || scope == "all")
                        continue;
                    var candidates = owner.GetMembers(member.Name.Identifier.ValueText).OfType<IMethodSymbol>()
                        .Where(m => m.Parameters.Length == invocation.ArgumentList.Arguments.Count).ToArray();
                    if (candidates.Length == 1 && candidates[0].DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is MethodDeclarationSyntax resolved)
                    {
                        if (candidates[0].IsStatic)
                            events.UnionWith(Raised(resolved));
                        calls.Add(new { candidates[0].Name, Type = PrefabType(owner), File = resolved.SyntaxTree.FilePath, Line = GetLine(invocation), Code = code, Changed = Changed(invocation), Scope = scope, Inferred = true });
                    }
                    continue;
                }
                var target = call.TargetMethod;
                if (target is { Name: "GetComponents", TypeArguments.Length: 1 } && target.ContainingNamespace.ToDisplayString() == "UnityEngine" && PrefabScope(call.Instance, model) == "self")
                    collects.Add(PrefabType(target.TypeArguments[0]));
                target = target.PartialImplementationPart ?? target;
                if (target.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is not MethodDeclarationSyntax destination)
                    continue;
                calls.Add(new
                {
                    Name = destination.Identifier.ValueText,
                    Type = PrefabType(target.ContainingType),
                    File = destination.SyntaxTree.FilePath,
                    Line = GetLine(invocation),
                    Code = code,
                    Changed = Changed(invocation),
                    Scope = PrefabScope(call.Instance, model)
                });
                if (!SymbolEqualityComparer.Default.Equals(method.ContainingType, target.ContainingType))
                    events.UnionWith(Raised(destination));
            }
            return new { Name = declaration.Identifier.ValueText, Line = GetLine(declaration), Contract = PrefabContract(method), Collects = collects.ToArray(), Calls = calls.ToArray(), Events = events.ToArray(), Listens = listens.ToArray() };
        }

        var facts = new List<object>();
        foreach (var file in input.PrefabFiles ?? [])
        {
            if (!sources.TryGetValue(file, out var tree))
                continue;
            var name = Path.GetFileNameWithoutExtension(file);
            foreach (var declaration in tree.GetRoot().DescendantNodes().OfType<ClassDeclarationSyntax>())
            {
                if (declaration.Identifier.ValueText != name || declaration.Parent is TypeDeclarationSyntax || getModel(tree).GetDeclaredSymbol(declaration) is not INamedTypeSymbol component)
                    continue;
                var methods = new List<object>();
                foreach (var method in component.GetMembers().OfType<IMethodSymbol>())
                {
                    var implementation = method.PartialImplementationPart ?? method;
                    if (implementation.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax() is MethodDeclarationSyntax member)
                        methods.Add(Inspect(implementation, member));
                }
                facts.Add(new { File = file, Type = PrefabType(component), Fields = Fields(component).ToArray(), Methods = methods.ToArray() });
            }
        }
        return facts.ToArray();
    }
}
