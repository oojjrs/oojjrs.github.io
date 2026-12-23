using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record Conversion(string File, int Line, int Offset, string Input, string Method, string? Serialization);

    private static Conversion? EnumConversion(SemanticModel model, InvocationExpressionSyntax call, Func<SyntaxTree, SemanticModel> getModel)
    {
        if (model.GetSymbolInfo(call).Symbol is not IMethodSymbol { Name: "Parse", ContainingType.SpecialType: SpecialType.System_Enum } method)
            return null;
        if (model.GetOperation(call) is not IInvocationOperation invocation)
            return null;

        var input = invocation.Arguments.FirstOrDefault(a => a.Parameter?.Type.SpecialType == SpecialType.System_String);
        if (input == null || input.Value.ConstantValue.HasValue)
            return null;

        var source = model.GetSymbolInfo(input.Value.Syntax).Symbol;
        return new(call.SyntaxTree.FilePath, GetLine(call), call.SpanStart, source?.ToDisplayString() ?? "string", method.ToDisplayString(), Serialization(invocation, getModel));
    }

    private static string? Serialization(IInvocationOperation parse, Func<SyntaxTree, SemanticModel> getModel)
    {
        if (parse.Parent is IInvocationOperation { TargetMethod.Name: "ToString", Arguments.Length: 0 } direct && direct.Instance == parse)
            return GetKey(direct.Syntax);
        if (parse.Parent is not IArgumentOperation { Parameter: { } argument, Parent: IInvocationOperation helper })
            return null;
        if (helper.TargetMethod.DeclaringSyntaxReferences is not [var reference])
            return null;

        var declaration = reference.GetSyntax();
        var model = getModel(declaration.SyntaxTree);
        foreach (var call in declaration.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            if (model.GetOperation(call) is not IInvocationOperation { TargetMethod.Name: "ToString", Arguments.Length: 0, Instance: IParameterReferenceOperation read })
                continue;
            if (SymbolEqualityComparer.Default.Equals(read.Parameter, argument.OriginalDefinition))
                return GetKey(call);
        }

        return null;
    }
}
