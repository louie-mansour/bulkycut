DB_USER := bulky
DB_NAME := bulky_cut

.PHONY: db db-test eval

db:
	docker compose exec postgres psql -U $(DB_USER) -d $(DB_NAME)

db-test:
	docker compose exec postgres psql -U $(DB_USER) -d $(DB_NAME)_test

eval:
	npm run eval
