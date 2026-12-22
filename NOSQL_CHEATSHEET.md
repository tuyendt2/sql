# NoSQL Cheat Sheet

Short versions to memorise. Explanations are in [NOSQL_GUIDE.md](NOSQL_GUIDE.md).

## Memory tricks

| Remember | It means |
|---|---|
| **"SQL: data first. NoSQL: questions first"** | list your queries, then design the data |
| **"Read together, live together"** | embed what you read together, reference the rest |
| **"If it grows forever, it moves out"** | no endless arrays inside a document |
| **"ESR"** | index order in MongoDB: **E**quality, **S**ort, **R**ange |
| **"Match early, group late"** | put `$match` first in a pipeline |
| **"No `$set`, no update"** | `updateOne` needs an operator |
| **"One document = one transaction"** | a change to a single document is always atomic |
| **"Database first, then delete the key"** | the order of a write with a cache |
| **"Every cache key must die"** | always set `EX` |
| **"SCAN, never KEYS"** | `KEYS` blocks the whole server |
| **"Pub/Sub shouts, streams write it down"** | shouted messages are lost if nobody listens |
| **"No partition key, no query"** | Cassandra and DynamoDB |
| **"Replicas = same data, shards = different data"** | copies against splitting |

## Which database?

| Need | Use |
|---|---|
| not sure | PostgreSQL |
| varied or nested objects | MongoDB |
| cache, counters, leaderboards, sessions | Redis |
| massive writes on many servers | Cassandra |
| key lookups on AWS, no servers | DynamoDB |
| relationships of relationships | Neo4j |
| text search with typos | Elasticsearch |

## SQL to MongoDB

| SQL | MongoDB |
|---|---|
| `SELECT name FROM products WHERE price > 50` | `db.products.find({ price: { $gt: 50 } }, { name: 1 })` |
| `ORDER BY price DESC LIMIT 3` | `.sort({ price: -1 }).limit(3)` |
| `COUNT(*)` | `db.products.countDocuments({ ... })` |
| `INSERT` | `insertOne({ ... })` / `insertMany([ ... ])` |
| `UPDATE ... SET price = 5` | `updateOne({ ... }, { $set: { price: 5 } })` |
| `SET stock = stock - 1` | `{ $inc: { stock: -1 } }` |
| `DELETE` | `deleteOne({ ... })` / `deleteMany({ ... })` |
| upsert | `updateOne(filter, change, { upsert: true })` |
| `UPDATE ... RETURNING` | `findOneAndUpdate(...)` |
| `WHERE` / `HAVING` | `$match` before / after `$group` |
| `GROUP BY` + `SUM` | `{ $group: { _id: "$x", total: { $sum: "$y" } } }` |
| `LEFT JOIN` | `$lookup` |
| window functions | `$setWindowFields` |
| recursive CTE | `$graphLookup` |
| `CHECK`, `NOT NULL` | `$jsonSchema` validator |
| procedure | app function, with `withTransaction` if needed |
| trigger | change stream: `watch()` |
| materialized view | `$merge` |
| `EXPLAIN ANALYZE` | `.explain("executionStats")` |

## MongoDB operators

| Filters | Updates | Arrays |
|---|---|---|
| `$eq $ne $gt $gte $lt $lte` | `$set $unset` | `$push $pull $addToSet` |
| `$in $nin` | `$inc $mul` | `$elemMatch` (one element matches all) |
| `$and $or $not` | `$min $max` | `$size $all` |
| `$exists $type $regex` | `$setOnInsert` | `"items.$[x].qty"` + `arrayFilters` |

## MongoDB templates

```js
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $unwind: "$items" },
  { $group: { _id: "$items.name", units: { $sum: "$items.qty" } } },
  { $sort: { units: -1 } },
  { $limit: 5 },
])

db.products.bulkWrite([
  { updateOne: { filter: { _id: 1 }, update: { $inc: { stock: 5 } } } },
  { updateOne: { filter: { _id: 2 }, update: { $inc: { stock: 5 } } } },
], { ordered: false })

const session = db.getMongo().startSession();

session.withTransaction(() => {
  const shop = session.getDatabase("nosql_tutorial");
  shop.products.updateOne({ _id: 1 }, { $inc: { stock: -1 } });
  shop.orders.updateOne({ _id: 8 }, { $set: { status: "paid" } });
})

session.endSession()
```

## MongoDB indexes

```js
db.orders.createIndex({ customerId: 1, orderedAt: -1 })                 // compound

db.customers.createIndex({ email: 1 }, { unique: true })                // no duplicates

db.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })    // TTL: deletes itself

db.orders.createIndex({ orderedAt: 1 }, { partialFilterExpression: { status: "pending" } })   // partial
```

In `explain`: `COLLSCAN` = no index (bad). `IXSCAN` = index (good). Aim for `totalDocsExamined` close to `nReturned`.

## Redis types

| Type | Main commands | For |
|---|---|---|
| String | `SET k v EX 60`, `GET`, `INCR`, `MGET` | cache, counters |
| Hash | `HSET k f v`, `HGET`, `HGETALL`, `HINCRBY` | objects, carts |
| List | `LPUSH`, `RPOP`, `LRANGE k 0 -1`, `LTRIM` | recent items |
| Set | `SADD`, `SISMEMBER`, `SINTER` | tags, uniqueness |
| Sorted set | `ZADD k 10 m`, `ZINCRBY`, `ZRANGE k 0 9 REV WITHSCORES` | leaderboards |
| Stream | `XADD k * f v`, `XREADGROUP`, `XACK` | reliable queues |

## Redis: common jobs

```text
# cache for 5 minutes
> SET product:3 "{\"price\":200}" EX 300
OK

# counter
> INCR views:home
(integer) 1

# lock: only one winner, frees itself after 10 seconds
> SET lock:job my-token NX PX 10000
OK

# all together, nothing in between (but no rollback)
> MULTI
OK
> INCR a
QUEUED
> INCR b
QUEUED
> EXEC
1) (integer) 1
2) (integer) 1

# time left: -1 = never expires, -2 = no such key
> TTL product:3
(integer) 300
```

| Want | Use |
|---|---|
| decide and act in one step | Lua: `EVAL`, or `FUNCTION LOAD` + `FCALL` |
| many commands quickly | pipelining |
| react to an expired key | keyspace notifications |
| keep memory under control | `maxmemory` + `allkeys-lru` |
| survive a restart | AOF: `appendonly yes` |

## Cache problems

| Name | Picture | Fix |
|---|---|---|
| Stale | old newspaper | delete on write + expiry |
| Stampede | everyone runs to one door | a lock: one rebuilds |
| Avalanche | all doors close at once | random extra time on each expiry |
| Penetration | asking for something that isn't there | cache "not found" briefly |

## The other four

| | Main rule | Query |
|---|---|---|
| Cassandra | one table per query, always give the partition key | `SELECT * FROM t WHERE pk = 1 AND day > '2026-01-01'` |
| DynamoDB | `Query`, never `Scan` | `PK = :pk AND begins_with(SK, :prefix)` |
| Neo4j | draw the pattern | `MATCH (a)-[:BOUGHT]->(p) RETURN p` |
| Elasticsearch | `text` to search, `keyword` to filter | `{ "query": { "match": { "name": "laptop" } } }` |

## Flash cards

Answer aloud before opening each one. Repeat the ones you miss tomorrow, then after 3 days, then after 7.

<details><summary>1. Embed or reference?</summary>Embed if you read it together and it stays small. Reference if it grows forever or many parents share it.</details>
<details><summary>2. When do you need $elemMatch?</summary>When one array element must match several conditions. Without it, different elements can each match one.</details>
<details><summary>3. What does ESR stand for?</summary>Equality, Sort, Range: the field order in a compound index.</details>
<details><summary>4. What replaces a trigger in MongoDB?</summary>A change stream. It runs after the write, in your own program, and can't reject the change.</details>
<details><summary>5. How do you avoid overselling in MongoDB?</summary>findOneAndUpdate with stock: { $gte: qty } in the filter and $inc in the update. null means sold out.</details>
<details><summary>6. What does insertMany do with ordered: false?</summary>It keeps going after an error and reports the failures at the end.</details>
<details><summary>7. On a write with cache-aside, what comes first?</summary>Update the database, then delete the key.</details>
<details><summary>8. Does MULTI/EXEC roll back?</summary>No. If one command fails, the others still take effect.</details>
<details><summary>9. Pub/Sub or streams?</summary>Pub/Sub if losing a message is fine. Streams if every message must be handled.</details>
<details><summary>10. What does SET key value NX EX 10 do?</summary>It sets the key only if it doesn't exist, for 10 seconds. It's a simple lock.</details>
<details><summary>11. Why is KEYS * dangerous?</summary>Redis runs one command at a time, so everything waits while it looks at every key. Use SCAN.</details>
<details><summary>12. Why does Cassandra refuse WHERE total > 1000?</summary>There's no partition key, so it would have to ask every server. Make a table for that query.</details>
<details><summary>13. What makes a good shard key?</summary>Many different values, even traffic, and it's in most of your queries.</details>
<details><summary>14. How does NoSQL injection work?</summary>The attacker sends an operator like { $ne: null } where you expect text. Check the type of every input.</details>
