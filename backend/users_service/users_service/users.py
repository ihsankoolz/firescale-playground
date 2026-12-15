from shared.money import format_cents


def display_name(first: str, last: str) -> str:
    return f"{first.strip()} {last.strip().title()}"


def initials(first: str, last: str) -> str:
    return f"{first[:1]}{last[:1]}".upper()


def balance_line(name: str, cents: int, currency: str = "SGD") -> str:
    return f"{name}: {format_cents(cents, currency)}"
