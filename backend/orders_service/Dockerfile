FROM python:3.12-slim
WORKDIR /app
COPY orders_service/requirements.txt .
RUN pip install -r requirements.txt
COPY shared ./shared
COPY orders_service/orders_service ./orders_service
CMD ["python", "-m", "orders_service.app"]
