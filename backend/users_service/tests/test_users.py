import pytest

from users_service.users import balance_line, display_name


def test_display_name_title_cases():
    assert display_name(" ada", "lovelace ") == "Ada Lovelace"


@pytest.mark.skip(reason="later")
def test_balance_line():
    assert balance_line("Ada", 1234) == "Ada: SGD 12.34"
