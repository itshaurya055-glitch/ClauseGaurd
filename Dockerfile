FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src/ ./src/
RUN npm run build

FROM public.ecr.aws/lambda/python:3.12
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY src/ ${LAMBDA_TASK_ROOT}/
COPY --from=frontend /build/dist/index.html ${LAMBDA_TASK_ROOT}/index.html
COPY model/ ${LAMBDA_TASK_ROOT}/model/
CMD ["app.handler"]
