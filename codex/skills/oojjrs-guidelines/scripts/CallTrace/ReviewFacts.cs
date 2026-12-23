using System.Collections.Generic;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record CollectionChange(string File, int Line, string Owner, string Type, string Operation);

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

    private static string? SynchronousMethodGroup(SemanticModel model, IOperation? operation)
    {
        if (operation is not IMethodReferenceOperation { Method.IsAsync: false, Syntax: ExpressionSyntax expression, Parent: IDelegateCreationOperation { Parent: IArgumentOperation argument } } reference)
            return null;
        if ((reference.Method.IsStatic == false) && (reference.IsVirtual || (reference.Method.ContainingType.IsReferenceType == false) || reference.Instance is not IInstanceReferenceOperation { ReferenceKind: InstanceReferenceKind.ContainingTypeInstance }))
            return null;
        if (argument.Parameter?.OriginalDefinition.Type.TypeKind != TypeKind.Delegate)
            return null;

        return SynchronousConsumer(model, expression);
    }

    private static string? SynchronousConsumer(SemanticModel model, ExpressionSyntax expression)
    {
        if ((expression is AnonymousFunctionExpressionSyntax { AsyncKeyword.RawKind: not 0 }) || (expression.Parent is not ArgumentSyntax argument) || (argument.Parent?.Parent is not InvocationExpressionSyntax call))
            return null;

        while (model.GetSymbolInfo(call).Symbol is IMethodSymbol method)
        {
            var owner = method.ContainingType;
            if (owner.ContainingAssembly.Name is not ("System.Linq" or "System.Core" or "System.Private.CoreLib" or "mscorlib" or "System.Collections"))
                return null;

            if (owner.OriginalDefinition.ToDisplayString() == "System.Collections.Generic.List<T>")
                return method.Name is "ForEach" or "Exists" or "Find" or "FindAll" or "FindLast" or "FindIndex" or "FindLastIndex" or "TrueForAll" or "RemoveAll" or "ConvertAll" ? "List." + method.Name : null;
            if (owner.ToDisplayString() != "System.Linq.Enumerable")
                return null;
            if (method.Name is "Any" or "All" or "Count" or "LongCount" or "First" or "FirstOrDefault" or "Last" or "LastOrDefault" or "Single" or "SingleOrDefault" or "Aggregate" or "ToArray" or "ToList" or "ToDictionary" or "ToHashSet" or "ToLookup" or "Max" or "Min" or "MaxBy" or "MinBy" or "Sum" or "Average")
                return "Enumerable." + method.Name;
            if ((method.Name is not ("Where" or "Select" or "TakeWhile" or "SkipWhile")) || (call.Parent is not MemberAccessExpressionSyntax member) || (member.Parent is not InvocationExpressionSyntax next))
                return null;

            call = next;
        }

        return null;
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

        return edge with { Call = $"{edge.Call} [conditional synchronous callback via {string.Join(" inside ", callbacks)}]" };
    }
}
