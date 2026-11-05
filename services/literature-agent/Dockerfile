FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY pasa ./pasa
COPY biomni ./biomni
COPY app ./app
RUN useradd --system --user-group --uid 10001 --create-home --home-dir /home/agent agent \
    && mkdir -p /home/agent/.pqa/indexes \
    && chown -R agent:agent /home/agent
ENV HOME=/home/agent
USER agent
EXPOSE 8790
HEALTHCHECK CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8790/healthz',timeout=3)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8790", "--timeout-keep-alive", "300"]
