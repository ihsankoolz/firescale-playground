from shared.money import format_cents, to_cents


def order_total(lines: list[tuple[str, int]]) -> int:
    """Sum (unit price, quantity) lines into cents. Prices are strings."""
    return sum(to_cents(price) * qty for price, qty in lines)


def receipt(lines: list[tuple[str, int]], currency: str = "SGD") -> str:
    return f"Total: {format_cents(order_total(lines), currency)}"
