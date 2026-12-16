import random


def test_sometimes_fails():
    # Fails about 1 run in 3, on purpose: the flaky scenario.
    assert random.random() >= 1 / 3
