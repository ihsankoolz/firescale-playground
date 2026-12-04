from shared.config import currency


def test_currency_is_a_three_letter_code():
    assert len(currency()) == 3
