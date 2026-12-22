using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed record ConsumerLink(string From, string File, int Line, string Action, string? To, bool Candidate);

    private static string Label(ISymbol value)
    {
        if (value is IParameterSymbol or ILocalSymbol)
            return value.ContainingSymbol.ToDisplayString() + "/" + value.Name;

        return value.ToDisplayString();
    }

    private static IEnumerable<ISymbol> Members(ITypeSymbol? type, string name)
    {
        for (var current = type; current != null; current = current.BaseType)
        {
            var members = current.GetMembers(name);
            if (members.Length > 0)
                return members;
        }

        return [];
    }

    private static ITypeSymbol? ReceiverType(SemanticModel model, ExpressionSyntax expression)
    {
        var type = model.GetTypeInfo(expression).Type;
        if ((type != null) && (type.TypeKind != TypeKind.Error))
            return type;

        if (expression is MemberAccessExpressionSyntax member)
        {
            var receiver = ReceiverType(model, member.Expression);
            return Members(receiver, member.Name.Identifier.ValueText).OfType<IPropertySymbol>().FirstOrDefault()?.Type;
        }

        if (expression is InvocationExpressionSyntax call)
        {
            var name = call.Expression is MemberAccessExpressionSyntax access ? access.Name : call.Expression;
            if (name is GenericNameSyntax { Identifier.ValueText: "GetComponent" or "GetComponentInParent" or "GetComponentInChildren", TypeArgumentList.Arguments.Count: 1 } component)
                return model.GetTypeInfo(component.TypeArgumentList.Arguments[0]).Type;
        }

        return null;
    }

    private static object TraceConsumers(HashSet<ISymbol> storage, Dictionary<string, List<SyntaxNode>> names, Func<SyntaxTree, SemanticModel> getModel)
    {
        var pending = new Queue<ISymbol>(storage);
        var visited = new HashSet<ISymbol>(storage, SymbolEqualityComparer.Default);
        var links = new HashSet<ConsumerLink>();
        const int limit = 96;

        while ((links.Count < limit) && pending.TryDequeue(out var value))
        {
            if (names.TryGetValue(value.Name, out var references) == false)
                continue;

            foreach (var use in references)
            {
                if (links.Count >= limit)
                    break;

                var model = getModel(use.SyntaxTree);
                var symbol = model.GetSymbolInfo(use).Symbol;
                var candidate = symbol == null;
                if (candidate && (use.Parent is MemberAccessExpressionSyntax access) && (access.Name == use))
                {
                    var receiver = ReceiverType(model, access.Expression);
                    symbol = Members(receiver, value.Name).FirstOrDefault(m => SymbolEqualityComparer.Default.Equals(GetOriginal(m), value));
                }
                if (SymbolEqualityComparer.Default.Equals(GetOriginal(symbol), value) == false)
                    continue;

                void Link(string action, ISymbol? destination, bool uncertain)
                {
                    destination = GetOriginal(destination);
                    if (SymbolEqualityComparer.Default.Equals(destination, value))
                        return;
                    if (destination?.DeclaringSyntaxReferences.Length == 0)
                        destination = null;

                    if ((destination is IMethodSymbol { ReturnType.SpecialType: SpecialType.System_Boolean }) || (destination is IPropertySymbol { Type.SpecialType: SpecialType.System_Boolean }) || (destination is ILocalSymbol { Type.SpecialType: SpecialType.System_Boolean }))
                        destination = null;

                    links.Add(new(Label(value), use.SyntaxTree.FilePath, GetLine(use), action, destination == null ? null : Label(destination), candidate || uncertain));
                    if ((destination != null) && visited.Add(destination))
                        pending.Enqueue(destination);
                }

                foreach (var node in use.Ancestors())
                {
                    if (node is ArgumentSyntax argument && argument.Parent?.Parent is InvocationExpressionSyntax call)
                    {
                        var parameter = (model.GetOperation(argument) as IArgumentOperation)?.Parameter;
                        if (parameter?.DeclaringSyntaxReferences.Length > 0)
                        {
                            Link("pass", parameter, false);
                            break;
                        }
                        if (parameter == null)
                        {
                            var info = model.GetSymbolInfo(call);
                            IEnumerable<ISymbol> choices = info.Symbol != null ? [info.Symbol] : info.CandidateSymbols;
                            if ((choices.Any() == false) && (call.Expression is MemberAccessExpressionSyntax method))
                                choices = Members(ReceiverType(model, method.Expression), method.Name.Identifier.ValueText);

                            var targets = choices.OfType<IMethodSymbol>().Where(m => (m.DeclaringSyntaxReferences.Length > 0) && (m.Parameters.Length == call.ArgumentList.Arguments.Count)).ToArray();
                            foreach (var target in targets)
                            {
                                var arg = argument.NameColon?.Name.Identifier.ValueText;
                                var possible = arg == null ? target.Parameters[call.ArgumentList.Arguments.IndexOf(argument)] : target.Parameters.FirstOrDefault(p => p.Name == arg);
                                Link("possible argument", possible, true);
                            }
                            if (targets.Length > 0)
                                break;
                        }
                        if (call.Expression is MemberAccessExpressionSyntax invocation)
                        {
                            var name = invocation.Name.Identifier.ValueText;
                            if (name is "Add" or "AddRange" or "TryAdd" or "UnionWith" or "Insert" or "Enqueue" or "Push")
                            {
                                Link("store via " + name, model.GetSymbolInfo(invocation.Expression).Symbol, true);
                                break;
                            }
                        }
                    }
                    if (node is InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax read } lookup && (read.Name.Identifier.ValueText == "TryGetValue") && read.Expression.Span.Contains(use.Span))
                    {
                        var output = lookup.ArgumentList.Arguments.LastOrDefault()?.Expression;
                        if (output != null)
                        {
                            var result = output is DeclarationExpressionSyntax variable ? model.GetDeclaredSymbol(variable.Designation) : model.GetSymbolInfo(output).Symbol;
                            Link("lookup", result, true);
                        }
                        break;
                    }
                    if (node is ForEachStatementSyntax loop && loop.Expression.Span.Contains(use.Span))
                    {
                        Link("enumerate", model.GetDeclaredSymbol(loop), false);
                        break;
                    }
                    if (node is AssignmentExpressionSyntax assignment)
                    {
                        if (assignment.Left is ElementAccessExpressionSyntax index)
                            Link("indexed store", model.GetSymbolInfo(index.Expression).Symbol, false);
                        else if (assignment.Right.Span.Contains(use.Span))
                        {
                            var receiver = model.GetSymbolInfo(assignment.Left).Symbol;
                            Link(assignment.Left is MemberAccessExpressionSyntax field ? "assign " + field.Name.Identifier.ValueText : "assign", receiver, receiver == null);
                        }
                        break;
                    }
                    if (node is VariableDeclaratorSyntax local)
                    {
                        Link("bind", model.GetDeclaredSymbol(local), false);
                        break;
                    }
                    if (node is ReturnStatementSyntax or ArrowExpressionClauseSyntax)
                    {
                        var owner = node.Ancestors().FirstOrDefault(n => n is MethodDeclarationSyntax or PropertyDeclarationSyntax or LocalFunctionStatementSyntax or AnonymousFunctionExpressionSyntax);
                        if (owner is not null and not AnonymousFunctionExpressionSyntax)
                            Link("return", model.GetDeclaredSymbol(owner), false);
                        break;
                    }
                    if (IsCallable(node) || node is StatementSyntax)
                    {
                        if (node.SyntaxTree != value.DeclaringSyntaxReferences.FirstOrDefault()?.SyntaxTree || value is IParameterSymbol)
                            Link("read", null, false);
                        break;
                    }
                }
            }
        }

        return new { links, truncated = links.Count >= limit };
    }
}
