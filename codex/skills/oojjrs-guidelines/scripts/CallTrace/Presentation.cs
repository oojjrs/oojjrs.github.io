using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

public sealed partial class Program
{
    private sealed record Presentation(string File, int Line, string Owner, string Target);

    private static Presentation? DirectPresentation(SemanticModel model, InvocationExpressionSyntax call)
    {
        var owner = model.GetEnclosingSymbol(call.SpanStart);
        var net = owner?.ContainingType;
        while (net?.ContainingType?.ContainingType != null)
            net = net.ContainingType;

        if (owner == null || net is not { Name: "Net", IsStatic: true, ContainingType: { Name: "Hub", IsStatic: true } hub })
            return null;
        if (model.GetSymbolInfo(call).Symbol is not IMethodSymbol method)
            return null;

        string target;
        INamedTypeSymbol category;
        if (method is { IsStatic: true, ContainingType.Name: "Asker", Name: "OpenOk" or "OpenYesNo" })
        {
            category = method.ContainingType;
            target = method.Name;
        }
        else if ((method.Name is "SetActive" or "SetActiveSafety") && (call.Expression is MemberAccessExpressionSyntax access))
        {
            var panel = model.GetSymbolInfo(access.Expression).Symbol;
            if (panel is not (IPropertySymbol or IFieldSymbol) || (panel.IsStatic == false) || panel.ContainingType is not { Name: "Panel" } type)
                return null;

            category = type;
            target = panel.Name + "." + method.Name;
        }
        else
            return null;

        if (category.ContainingType is not { Name: "Ui", IsStatic: true } ui || (SymbolEqualityComparer.Default.Equals(ui.ContainingType, hub) == false))
            return null;

        return new(call.SyntaxTree.FilePath, GetLine(call), owner.ToDisplayString(), hub.Name + "." + ui.Name + "." + category.Name + "." + target);
    }
}
