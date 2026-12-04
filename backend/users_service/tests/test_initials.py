from users_service.users import initials


def test_initials():
    assert initials("ada", "lovelace") == "AL"
