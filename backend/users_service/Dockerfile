FROM python:3.12-slim
WORKDIR /app
COPY users_service/requirements.txt .
RUN pip install -r requirements.txt
COPY shared ./shared
COPY users_service/users_service ./users_service
CMD ["python", "-m", "users_service.app"]
