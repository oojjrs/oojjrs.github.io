using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

public sealed partial class Program
{
    private sealed class Dispatch
    {
        private readonly Dictionary<ISymbol, List<INamedTypeSymbol>> _receivers = new(SymbolEqualityComparer.Default);

        private readonly Dictionary<ISymbol, int> _ids = new(SymbolEqualityComparer.Default);

        public Dispatch(IEnumerable<INamedTypeSymbol> types)
        {
            foreach (var type in types.Distinct<INamedTypeSymbol>(SymbolEqualityComparer.Default))
            {
                if (type.IsAbstract || (type.TypeKind is not (TypeKind.Class or TypeKind.Struct)))
                    continue;
                _ids.Add(type, _ids.Count);
                foreach (var slot in Ancestors(type).Concat(type.AllInterfaces))
                {
                    if (_receivers.TryGetValue(slot.OriginalDefinition, out var implementations) == false)
                        _receivers[slot.OriginalDefinition] = implementations = new();
                    implementations.Add(type);
                }
            }
        }

        private static IEnumerable<INamedTypeSymbol> Ancestors(INamedTypeSymbol type)
        {
            for (var current = type; current != null; current = current.BaseType)
                yield return current;
        }

        private static bool Same(ISymbol? a, ISymbol? b)
        {
            return SymbolEqualityComparer.Default.Equals(GetOriginal(a), GetOriginal(b));
        }

        private static bool Compatible(INamedTypeSymbol type, ITypeSymbol? receiver)
        {
            if (receiver is ITypeParameterSymbol parameter)
                return parameter.ConstraintTypes.All(constraint => Compatible(type, constraint));
            if (receiver is not INamedTypeSymbol named)
                return false;
            var chain = named.TypeKind == TypeKind.Interface ? type.AllInterfaces.AsEnumerable() : Ancestors(type);
            return chain.Any(slot => Matches(slot, named));
        }

        private static bool Matches(INamedTypeSymbol slot, INamedTypeSymbol named)
        {
            return Same(slot, named) && (IsOpenType(slot) || IsOpenType(named) || SymbolEqualityComparer.Default.Equals(slot, named) || named.TypeParameters.Any(t => t.Variance != VarianceKind.None));
        }

        private static IMethodSymbol? Accessor(ISymbol? symbol, MethodKind kind)
        {
            if (symbol is IPropertySymbol property)
                return kind == MethodKind.PropertySet ? property.SetMethod : property.GetMethod;
            return symbol as IMethodSymbol;
        }

        private static IMethodSymbol? Effective(INamedTypeSymbol type, IMethodSymbol slot)
        {
            if (slot.IsVirtual || slot.IsOverride || slot.IsAbstract)
            {
                foreach (var level in Ancestors(type))
                {
                    foreach (var candidate in level.GetMembers(slot.Name).OfType<IMethodSymbol>())
                    {
                        for (var current = candidate; current != null; current = current.OverriddenMethod)
                        {
                            if (Same(current, slot))
                                return candidate;
                        }
                    }
                }
            }
            return slot;
        }

        private static IEnumerable<IMethodSymbol> Slots(INamedTypeSymbol type, IMethodSymbol method)
        {
            if (method.ContainingType.TypeKind != TypeKind.Interface)
            {
                yield return method;
                yield break;
            }

            var member = method.AssociatedSymbol ?? method;
            foreach (var contract in type.AllInterfaces.Where(i => Matches(i, method.ContainingType)))
            {
                var actual = contract.GetMembers(member.Name).FirstOrDefault(m => Same(m, member));
                if ((actual != null) && (Accessor(type.FindImplementationForInterfaceMember(actual), method.MethodKind) is IMethodSymbol implementation))
                    yield return implementation;
            }
        }

        public static bool IsPolymorphic(IMethodSymbol method, IOperation? operation)
        {
            if (operation is IInvocationOperation { IsVirtual: false } || operation?.Syntax is MemberAccessExpressionSyntax { Expression: BaseExpressionSyntax })
                return false;
            return method.IsAbstract || method.IsVirtual || method.IsOverride || method.ContainingType.TypeKind == TypeKind.Interface;
        }

        public IEnumerable<IMethodSymbol> Resolve(IMethodSymbol method, IOperation? operation)
        {
            if (IsPolymorphic(method, operation) == false)
            {
                yield return method;
                yield break;
            }

            var instance = operation switch
            {
                IInvocationOperation call => call.Instance,
                IMemberReferenceOperation access => access.Instance,
                _ => null
            };
            var receiver = instance?.Type ?? method.ContainingType;
            if (_receivers.TryGetValue(method.ContainingType.OriginalDefinition, out var types) == false)
                yield break;
            foreach (var type in types)
            {
                if ((instance is IObjectCreationOperation && Same(type, receiver) == false) || (Compatible(type, receiver) == false))
                    continue;
                foreach (var slot in Slots(type, method))
                {
                    if (Effective(type, slot) is { IsAbstract: false } candidate)
                        yield return (IMethodSymbol)GetOriginal(candidate)!;
                }
            }
        }

        public Edge Link(SyntaxNode caller, SyntaxNode site, string key, ISymbol target, ISymbol? referenced, IOperation? operation)
        {
            var edge = new Edge(GetKey(caller), GetLine(site), site.SpanStart, site.Span.End, key, site.ToString());
            var instance = operation switch
            {
                IInvocationOperation call => call.Instance,
                IMemberReferenceOperation access => access.Instance,
                _ => null
            };
            var expected = Accessor(target, MethodKind.PropertyGet);
            var method = expected == null ? null : Accessor(referenced, expected.MethodKind);
            if ((instance == null) || (method == null) || method.IsStatic || method.IsExtensionMethod)
                return edge;
            var same = instance is IInstanceReferenceOperation { ReferenceKind: InstanceReferenceKind.ContainingTypeInstance };
            if (_receivers.TryGetValue(method.ContainingType.OriginalDefinition, out var types) == false)
                return edge;
            var ids = new HashSet<int>();
            foreach (var type in types)
            {
                if ((instance is IObjectCreationOperation && Same(type, instance.Type) == false) || (Compatible(type, instance.Type) == false))
                    continue;
                if (IsPolymorphic(method, operation) && (Slots(type, method).Any(s => Same(Effective(type, s), expected)) == false))
                    continue;
                ids.Add(_ids[type]);
            }
            return edge with { Current = same, Receivers = ids.Count > 0 ? ids.ToArray() : null };
        }

        public bool Reaches(ISymbol? referenced, ISymbol target, IOperation? operation)
        {
            var expected = Accessor(target, MethodKind.PropertyGet);
            if (expected == null)
                return Same(referenced, target);
            var method = Accessor(referenced, expected.MethodKind);
            if (method == null)
                return false;
            if (IsPolymorphic(method, operation) == false)
                return Same(method, expected);
            return Resolve(method, operation).Any(candidate => Same(candidate, expected));
        }
    }
}
