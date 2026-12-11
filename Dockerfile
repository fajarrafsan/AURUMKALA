FROM maven:3-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml ./
COPY src/main ./src/main
RUN mvn --batch-mode --no-transfer-progress -DskipTests package

FROM eclipse-temurin:21-jre-noble
WORKDIR /app
RUN chown 10001:10001 /app
COPY --from=build /build/target/aurumkala-1.0.0-SNAPSHOT.jar ./aurumkala.jar
COPY --chmod=755 deploy/start.sh ./start.sh
USER 10001:10001
ENV PORT=10000
EXPOSE 10000
ENTRYPOINT ["/app/start.sh"]
