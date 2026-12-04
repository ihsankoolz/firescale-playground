from orders_service.orders import order_total, receipt


def test_order_total_sums_lines():
    assert order_total([("4.50", 2), ("1.05", 1)]) == 1005


def test_empty_order_is_zero():
    assert order_total([]) == 0


def test_receipt_formats_total():
    assert receipt([("4.50", 2)]) == "Total: SGD 9.00"
