# Learn SQL and NoSQL

Two hands-on courses that use the same small shop, so you can compare both worlds.

## SQL (PostgreSQL)

From the first `SELECT` to triggers, procedures, functions, batch jobs and caching.

| File | What it's for |
|---|---|
| [SQL_GUIDE.md](SQL_GUIDE.md) | The tutorial: 22 chapters with real query output and exercises. Start here |
| [SQL_CHEATSHEET.md](SQL_CHEATSHEET.md) | Short syntax, memory tricks and flash cards |
| [01_setup.sql](01_setup.sql) | Builds the practice database. Run it again to reset |
| [04_functions_procedures_triggers.sql](04_functions_procedures_triggers.sql) | 30 runnable examples with their results, from easy to hard. Needs no setup |

You need PostgreSQL 14 or newer (15 for the `MERGE` example).

## NoSQL (MongoDB, Redis and more)

MongoDB and Redis in depth, then short tours of Cassandra, DynamoDB, Neo4j and Elasticsearch.

| File | What it's for |
|---|---|
| [NOSQL_GUIDE.md](NOSQL_GUIDE.md) | The tutorial: 25 chapters with real output and exercises |
| [NOSQL_CHEATSHEET.md](NOSQL_CHEATSHEET.md) | SQL-to-MongoDB translation, Redis commands, memory tricks and flash cards |
| [02_mongodb_setup.js](02_mongodb_setup.js) | Builds the MongoDB practice data. Run it again to reset |
| [03_redis_functions.lua](03_redis_functions.lua) | Redis functions used in chapters 15 and 18 |

You need MongoDB 6 or newer and Redis 7.4 or newer. Chapter 2 of the guide has the setup steps.

New to databases? Do the SQL course first. NoSQL makes more sense once you know what it leaves out.
