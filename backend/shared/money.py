"""Money helpers both services use."""


def to_cents(amount: str) -> int:
    """Parse "12.34" into 1234 cents. A missing fraction is zero."""
    whole, _, frac = amount.partition(".")
    frac = (frac + "00")[:2]
    return int(whole) * 100 + int(frac)


def format_cents(cents: int, currency: str = "SGD") -> str:
    return f"{currency} {cents // 100}.{cents % 100:02d}"
