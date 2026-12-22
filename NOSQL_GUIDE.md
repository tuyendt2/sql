# NoSQL Guide: documents, caches, and when to use which

This guide teaches **MongoDB** and **Redis** in depth, because they're the two you're most likely to meet. It then gives short tours of **Cassandra, DynamoDB, Neo4j and Elasticsearch**. It uses the same shop as [SQL_GUIDE.md](SQL_GUIDE.md), so you can compare the two worlds side by side. Results shown are real output.

For quick recall, use [NOSQL_CHEATSHEET.md](NOSQL_CHEATSHEET.md).

## Contents

| Start | MongoDB | Redis | Others and practice |
|---|---|---|---|
| [1. What NoSQL is](#1-what-nosql-is) | [3. Reading documents](#3-reading-documents) | [13. Keys, strings and expiry](#13-keys-strings-and-expiry) | [19. Cassandra](#19-cassandra) |
| [2. Setup](#2-setup) | [4. Changing documents](#4-changing-documents) | [14. Data types](#14-data-types) | [20. DynamoDB](#20-dynamodb) |
| | [5. Modelling data](#5-modelling-data) | [15. Transactions, scripts and functions](#15-transactions-scripts-and-functions) | [21. Neo4j](#21-neo4j) |
| | [6. Aggregation](#6-aggregation) | [16. Pub/Sub and notifications](#16-pubsub-and-notifications) | [22. Elasticsearch](#22-elasticsearch) |
| | [7. Indexes and explain](#7-indexes-and-explain) | [17. Batches and streams](#17-batches-and-streams) | [23. Scaling and consistency](#23-scaling-and-consistency) |
| | [8. Transactions](#8-transactions) | [18. Caching patterns](#18-caching-patterns) | [24. Security](#24-security) |
| | [9. Functions and procedures](#9-functions-and-procedures) | | [25. Exercises](#25-exercises) |
| | [10. Triggers: change streams](#10-triggers-change-streams) | | |
| | [11. Batch processing](#11-batch-processing) | | |
| | [12. Caching in MongoDB](#12-caching-in-mongodb) | | |

---

# Part 1: Start

## 1. What NoSQL is

"NoSQL" means "not only SQL". It covers several kinds of database that give up some of what SQL databases do (joins, strict tables, transactions everywhere) to be better at one particular job.

| Family | Think of it as | Examples | Good at |
|---|---|---|---|
| Document | a folder of JSON files | MongoDB, Firestore | objects with varied or nested fields |
| Key-value | a giant dictionary | Redis, DynamoDB | very fast lookups by key, caching |
| Wide-column | sorted rows grouped by a key | Cassandra, ScyllaDB | huge write volumes, time series |
| Graph | dots and arrows | Neo4j | relationships: friends, routes, fraud |
| Search | the index at the back of a book | Elasticsearch, OpenSearch | text search, typos, ranking, logs |

### The biggest change in thinking

| SQL | NoSQL |
|---|---|
| Design tables around the **data**, then write any query | List your **queries** first, then shape the data to fit them |
| Store each fact once | Copying data is normal, and you must keep the copies in step |
| The database enforces the structure | Your app is often responsible for it |

### Which one should I use?

| Your need | Good first choice |
|---|---|
| Not sure, or a normal business app | **PostgreSQL**. It also stores JSON (`jsonb`) |
| Documents with varied fields, usually read as a whole | MongoDB |
| Caching, counters, rate limits, leaderboards, sessions | Redis, **next to** your main database |
| Constant heavy writes across many servers | Cassandra |
| Known key lookups on AWS, with no servers to manage | DynamoDB |
| "Friends of friends" questions | Neo4j |
| A search box | Elasticsearch, fed from your main database |

Many real systems combine them: PostgreSQL for the truth, Redis for speed, Elasticsearch for search.

### Where did my SQL features go?

| SQL | MongoDB | Redis |
|---|---|---|
| Table / row / column | collection / document / field | keys with a naming pattern |
| `JOIN` | embed the data, or `$lookup` | your app makes a second read |
| `GROUP BY` | aggregation pipeline | counters you maintain |
| Function / procedure | app code, or pipeline expressions | Lua functions |
| Trigger | change streams | keyspace notifications |
| Batch | `insertMany`, `bulkWrite` | pipelining, streams |
| Materialized view | `$merge` into a collection | any key with an expiry |
| Cache | TTL index | Redis *is* the cache |
| Transaction | yes, but rarely needed | `MULTI`/`EXEC`, Lua |

## 2. Setup

With Docker:

```bash
# MongoDB: a one-node "replica set", which transactions and change streams need
docker run -d --name nosql-mongo -p 127.0.0.1:27017:27017 mongo:8 --replSet rs0
sleep 5
docker exec nosql-mongo mongosh --quiet --eval 'rs.initiate({_id: "rs0", members: [{_id: 0, host: "localhost:27017"}]})'

# Redis: port 6380 on your machine, in case you already run a Redis on 6379
docker run -d --name nosql-redis -p 127.0.0.1:6380:6379 redis:7.4
```

`127.0.0.1` matters: these containers have no password, so only your own machine should reach them.

Load the practice shop:

```bash
docker cp 02_mongodb_setup.js nosql-mongo:/tmp/setup.js
docker exec nosql-mongo mongosh --quiet /tmp/setup.js
```

Open a MongoDB shell (chapters 3 to 12) or a Redis shell (chapters 13 to 18):

```bash
docker exec -it nosql-mongo mongosh nosql_tutorial
docker exec -it nosql-redis redis-cli
```

Broke something? Run the setup script again. It rebuilds the `nosql_tutorial` database.

---

# Part 2: MongoDB

A **document** is a JSON-like object. Documents live in **collections**, and each has a unique `_id`. The shell, `mongosh`, is a JavaScript console.

## 3. Reading documents

```js
db.orders.findOne({ _id: 6 })
```
```text
{
  _id: 6,
  customerId: 2,
  status: 'paid',
  orderedAt: ISODate('2026-03-02T12:00:00.000Z'),
  items: [
    { productId: 6, name: 'Kettle', qty: 2, price: 40 },
    { productId: 8, name: 'USB Cable', qty: 3, price: 10 }
  ]
}
```

One read returns the whole order, items included. In SQL this needed a join.

`find(filter, projection)` takes what to match, then which fields to show:

```js
db.products.find(
  { price: { $gt: 50 }, stock: { $gt: 0 } },   // both must be true
  { _id: 0, name: 1, price: 1 }                // 1 = show, 0 = hide
).sort({ price: -1 }).limit(3)                 // -1 = highest first
```
```text
[
  { name: 'Laptop Pro', price: 1500 },
  { name: 'Laptop Air', price: 1000 },
  { name: 'Headphones', price: 200 }
]
```

**Trap:** in `mongosh`, don't start a line with a dot. The shell runs each line as soon as it's complete, so a `.sort(...)` on its own line is lost. Keep it on the same line as the closing `)`, as above.

### Filter operators

| Want | Write |
|---|---|
| equal | `{ status: "paid" }` |
| compare | `{ price: { $gte: 10, $lt: 100 } }` |
| in a list | `{ status: { $in: ["paid", "shipped"] } }` |
| either one | `{ $or: [{ stock: 0 }, { price: { $lt: 20 } }] }` |
| inside an object | `{ "address.city": "London" }` (the quotes are required) |
| text pattern | `{ name: /^lap/i }` |
| compare two fields | `{ $expr: { $gt: ["$stock", "$price"] } }` |

```js
db.customers.find({ "address.city": "London" }, { name: 1 })
```
```text
[ { _id: 2, name: 'Ben Carter' }, { _id: 6, name: 'Femi Ade' } ]
```

### Missing fields

`{ field: null }` matches both a field set to `null` and a field that doesn't exist. Use `$exists` to be exact:

```js
db.customers.find({ address: { $exists: false } }, { name: 1 })
```
```text
[ { _id: 5, name: 'Elif Kaya' } ]
```

### Arrays

A plain filter matches if **any** element matches:

```js
db.products.find({ tags: "work" }, { _id: 0, name: 1, tags: 1 })
```
```text
[
  { name: 'Laptop Pro', tags: [ 'work', 'premium' ] },
  { name: 'Laptop Air', tags: [ 'work', 'light' ] }
]
```

**Trap:** two conditions on an array can be satisfied by two *different* elements. Order 1 has one laptop and two cables:

```js
// "Orders with 2 laptops", wrong: it finds an order with a laptop AND some item with qty 2
db.orders.countDocuments({ "items.name": "Laptop Pro", "items.qty": 2 })
```
```text
1
```

```js
// Right: $elemMatch needs a single element to match everything
db.orders.countDocuments({ items: { $elemMatch: { name: "Laptop Pro", qty: 2 } } })
```
```text
0
```

## 4. Changing documents

```js
db.products.insertOne({ name: "Toaster", category: "kitchen", price: 45, stock: 30 })
```
```text
{
  acknowledged: true,
  insertedId: ObjectId('6b29f6ffd0a39e2a47d861e0')
}
```

You didn't give an `_id`, so MongoDB made an `ObjectId`. It's unique across servers and roughly sorted by creation time.

Updates use operators that say *what* to change:

| Operator | Does |
|---|---|
| `$set` / `$unset` | set / remove a field |
| `$inc` / `$mul` | add / multiply a number |
| `$push` / `$pull` | add to / remove from an array |
| `$addToSet` | add to an array only if it isn't there yet |
| `$min` / `$max` | change only if the new value is lower / higher |
| `$currentDate` | set to now |

```js
db.products.updateOne(
  { name: "Toaster" },
  {
    $set: { "specs.watts": 800 },
    $inc: { stock: -1 },
    $addToSet: { tags: "breakfast" },
  }
)

db.products.findOne({ name: "Toaster" }, { _id: 0 })
```
```text
{
  name: 'Toaster',
  category: 'kitchen',
  price: 45,
  stock: 29,
  specs: { watts: 800 },
  tags: [ 'breakfast' ]
}
```

`updateMany` changes every match. `replaceOne` swaps the **entire** document, so any field you leave out is gone.

### Upsert: update or insert

```js
db.customers.updateOne(
  { email: "gita@example.com" },
  {
    $set: { name: "Gita Rao" },
    $setOnInsert: { createdAt: new Date("2026-04-01") },   // only when it's new
  },
  { upsert: true }
).upsertedCount
```
```text
1
```

Create a unique index on `email` as well. Without one, two upserts at the same moment can both insert.

### Change one item inside an array

```js
db.orders.updateOne(
  { _id: 6 },
  { $set: { "items.$[line].qty": 5 } },
  { arrayFilters: [{ "line.productId": 8 }] }    // which elements "line" refers to
)

db.orders.findOne({ _id: 6 }, { _id: 0, items: 1 })
```
```text
{
  items: [
    { productId: 6, name: 'Kettle', qty: 2, price: 40 },
    { productId: 8, name: 'USB Cable', qty: 5, price: 10 }
  ]
}
```

### Read and change in one step

`findOneAndUpdate` is atomic, so nobody can get in between:

```js
db.products.findOneAndUpdate(
  { _id: 3, stock: { $gte: 1 } },      // only if in stock
  { $inc: { stock: -1 } },
  { returnDocument: "after", projection: { name: 1, stock: 1 } }
)
```
```text
{ _id: 3, name: 'Headphones', stock: 49 }
```

If nothing matches, it returns `null`, which here means "sold out".

```js
db.products.deleteOne({ name: "Toaster" }).deletedCount
```
```text
1
```

**Safety habit:** run `find(filter)` first, check the result, then use the same filter to update or delete. `deleteMany({})` deletes everything.

## 5. Modelling data

The main question is: **put it inside the document (embed), or point to it (reference)?**

| Embed when | Reference when |
|---|---|
| you read them together | you often read them apart |
| the list has a small, known limit | the list can grow forever |
| the child belongs to one parent | many parents share it |
| *order → its items* | *customer → all their orders* |

```text
Embedded:     order { _id, items: [ {name, qty, price}, ... ] }
Referenced:   order { _id, customerId: 2 }  ──>  customer { _id: 2, name }
```

A document can be at most **16 MB**, but keep it far smaller. An array that grows forever (comments, log lines, events) belongs in its own collection.

### Useful patterns

| Pattern | Idea | Example |
|---|---|---|
| Snapshot | copy the value as it was at the time | `name` and `price` inside an order item |
| Extended reference | copy the few fields you always show | `customer: { id, name }` in an order |
| Subset | embed the newest few, keep the rest elsewhere | the last 10 reviews on a product |
| Computed | store a total and update it with `$inc` | `reviewCount` |
| Bucket | one document per hour or day of readings | sensor data |

The cost of copying: if a customer renames themselves, you must update every copy, or decide that old copies are fine.

### Schema validation: rules, like SQL constraints

MongoDB accepts any shape by default. Add rules for the fields that matter:

```js
db.createCollection("reviews", {
  validator: {
    $jsonSchema: {
      required: ["productId", "customerId", "rating"],
      properties: {
        productId:  { bsonType: "int" },
        customerId: { bsonType: "int" },
        rating:     { bsonType: "int", minimum: 1, maximum: 5 },
        body:       { bsonType: "string" },
      },
    },
  },
})

db.reviews.createIndex({ productId: 1, customerId: 1 }, { unique: true })   // one review each

db.reviews.insertOne({ productId: 3, customerId: 2, rating: 5, body: "Great sound" }).acknowledged
```
```text
true
```

```js
db.reviews.insertOne({ productId: 3, customerId: 4, rating: 9 }).acknowledged   // fails
```

The second insert fails with `Document failed validation`. There are **no foreign keys**: nothing checks that product 3 exists.

### Choosing types

- **Money:** `Decimal128("19.99")`, or whole cents as an integer. A normal number can't store 0.1 exactly.
- **Dates:** a real `Date`, never text. Text dates don't sort or calculate reliably.
- **Ids:** pick one type and stick to it. `"5"` and `5` don't match.

## 6. Aggregation

An aggregation is a **pipeline**: documents flow through stages, and each stage changes them.

| Stage | SQL equivalent |
|---|---|
| `$match` | `WHERE` (or `HAVING`, if it comes after `$group`) |
| `$project` / `$set` | the `SELECT` list / add a column |
| `$group` | `GROUP BY` |
| `$sort`, `$limit`, `$skip` | `ORDER BY`, `LIMIT`, `OFFSET` |
| `$unwind` | one row per array element |
| `$lookup` | `LEFT JOIN` |
| `$unionWith` | `UNION ALL` |
| `$setWindowFields` | window functions |
| `$graphLookup` | recursive CTE |
| `$merge` / `$out` | save the result to a collection |

Inside expressions, `"$price"` with a dollar sign means "the value of the field `price`".

**Best sellers:**

```js
db.orders.aggregate([
  { $match: { status: { $ne: "cancelled" } } },      // filter first: less work later
  { $unwind: "$items" },                             // one document per item
  { $group: {
      _id: "$items.name",                            // what to group by
      units: { $sum: "$items.qty" },
      revenue: { $sum: { $multiply: ["$items.qty", "$items.price"] } },
  } },
  { $sort: { revenue: -1 } },
  { $limit: 3 },
])
```
```text
[
  { _id: 'Laptop Pro', units: 2, revenue: 3000 },
  { _id: 'Laptop Air', units: 1, revenue: 1000 },
  { _id: 'Headphones', units: 4, revenue: 800 }
]
```

**Join customers to their orders:**

```js
db.customers.aggregate([
  { $match: { _id: { $lte: 6 } } },                  // the six original customers
  { $lookup: { from: "orders", localField: "_id", foreignField: "customerId", as: "orders" } },
  { $project: { _id: 0, name: 1, orderCount: { $size: "$orders" } } },
  { $sort: { orderCount: -1, name: 1 } },
])
```
```text
[
  { name: 'Ana Lopez', orderCount: 3 },
  { name: 'Ben Carter', orderCount: 2 },
  { name: 'Chi Nguyen', orderCount: 2 },
  { name: 'Dara Kim', orderCount: 1 },
  { name: 'Elif Kaya', orderCount: 1 },
  { name: 'Femi Ade', orderCount: 0 }
]
```

Like a `LEFT JOIN`, it keeps Femi, who has no orders. If you need `$lookup` in most queries, consider embedding, or a SQL database.

**Conditions and dates:** a small pivot table:

```js
db.orders.aggregate([
  { $group: {
      _id: { $dateToString: { date: "$orderedAt", format: "%Y-%m" } },
      total: { $sum: 1 },
      shipped: { $sum: { $cond: [{ $eq: ["$status", "shipped"] }, 1, 0] } },
      cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
  } },
  { $sort: { _id: 1 } },
])
```
```text
[
  { _id: '2026-01', total: 2, shipped: 2, cancelled: 0 },
  { _id: '2026-02', total: 3, shipped: 2, cancelled: 1 },
  { _id: '2026-03', total: 4, shipped: 0, cancelled: 0 }
]
```

**Window functions:** rank each employee within their department:

```js
db.employees.aggregate([
  { $setWindowFields: {
      partitionBy: "$department",
      sortBy: { salary: -1 },
      output: {
        rank: { $denseRank: {} },
        runningTotal: { $sum: "$salary", window: { documents: ["unbounded", "current"] } },
      },
  } },
  { $match: { department: "Engineering" } },
  { $project: { _id: 0, name: 1, salary: 1, rank: 1, runningTotal: 1 } },
])
```
```text
[
  { name: 'Hugo', salary: 7000, rank: 1, runningTotal: 7000 },
  { name: 'Jun', salary: 5500, rank: 2, runningTotal: 12500 },
  { name: 'Kira', salary: 5500, rank: 2, runningTotal: 18000 },
  { name: 'Mona', salary: 4500, rank: 3, runningTotal: 22500 }
]
```

**Walk a tree:** everything under Electronics:

```js
db.categories.aggregate([
  { $match: { _id: "electronics" } },
  { $graphLookup: {
      from: "categories",
      startWith: "$_id",
      connectFromField: "_id",
      connectToField: "parent",
      as: "below",
      depthField: "depth",
  } },
  { $unwind: "$below" },
  { $replaceWith: "$below" },
  { $sort: { depth: 1, _id: 1 } },
])
```
```text
[
  { _id: 'audio', parent: 'electronics', depth: Long('0') },
  { _id: 'computers', parent: 'electronics', depth: Long('0') },
  { _id: 'laptops', parent: 'computers', depth: Long('1') }
]
```

**Several answers in one query** with `$facet`, which suits a search page:

```js
db.products.aggregate([
  { $facet: {
      cheapest: [{ $sort: { price: 1 } }, { $limit: 2 }, { $project: { _id: 0, name: 1, price: 1 } }],
      perCategory: [{ $sortByCount: "$category" }, { $limit: 2 }],
      total: [{ $count: "products" }],
  } },
])
```
```text
[
  {
    cheapest: [
      { name: 'USB Cable', price: 10 },
      { name: 'Desk Lamp', price: 35 }
    ],
    perCategory: [ { _id: 'laptops', count: 2 }, { _id: 'kitchen', count: 2 } ],
    total: [ { products: 8 } ]
  }
]
```

## 7. Indexes and explain

Without an index, MongoDB reads every document (`COLLSCAN`). Full `explain` output is long, so here's a helper that shows the important parts:

```js
function plan(cursor) {
  const x = cursor.explain("executionStats");
  const stages = [];
  let s = x.queryPlanner.winningPlan;
  while (s) { stages.push(s.stage); s = s.inputStage; }
  return {
    stages: stages.join(" <- "),
    docsRead: x.executionStats.totalDocsExamined,
    returned: x.executionStats.nReturned,
  };
}

plan(db.events.find({ customerId: 42 }))
```
```text
{ stages: 'COLLSCAN', docsRead: 100000, returned: 20 }
```

It read 100,000 documents to return 20. Add an index:

```js
db.events.createIndex({ customerId: 1, createdAt: -1 })

plan(db.events.find({ customerId: 42 }).sort({ createdAt: -1 }))
```
```text
{ stages: 'FETCH <- IXSCAN', docsRead: 20, returned: 20 }
```

`docsRead` close to `returned` is what you want. The index also did the sorting, so there's no `SORT` stage.

### Order the fields by ESR: Equality, Sort, Range

```js
db.events.createIndex({ type: 1, createdAt: 1, customerId: 1 })

plan(db.events.find({ type: "purchase", customerId: { $gt: 4000 } }).sort({ createdAt: 1 }).limit(5))
```
```text
{ stages: 'LIMIT <- FETCH <- IXSCAN', docsRead: 5, returned: 5 }
```

`type` is the equality, `createdAt` the sort and `customerId` the range.

### Kinds of index

```js
db.customers.createIndex({ email: 1 }, { unique: true })                          // no duplicates

db.orders.createIndex({ orderedAt: 1 }, { partialFilterExpression: { status: "pending" } })   // only some documents

db.products.createIndex({ tags: 1 })                                              // array: one entry per tag

db.orders.createIndex({ customerId: 1, orderedAt: -1 })                           // compound

db.products.createIndex({ name: "text" })                                         // word search (one per collection)

db.products.find({ $text: { $search: "laptop" } }, { _id: 0, name: 1 })
```
```text
[ { name: 'Laptop Air' }, { name: 'Laptop Pro' } ]
```

An index on `{ a: 1, b: 1 }` helps queries on `a`, or on `a` and `b`, but not on `b` alone.

### Paging

`skip(100000)` still walks past 100,000 entries. Continue from the last item seen instead:

```js
const lastSeen = new Date("2026-02-20");     // from the previous page

db.events.find(
  { customerId: 42, createdAt: { $lt: lastSeen } },
  { _id: 1, createdAt: 1 }
).sort({ createdAt: -1 }).limit(3)
```
```text
[
  { _id: 70041, createdAt: ISODate('2026-02-18T15:21:00.000Z') },
  { _id: 65041, createdAt: ISODate('2026-02-15T04:01:00.000Z') },
  { _id: 60041, createdAt: ISODate('2026-02-11T16:41:00.000Z') }
]
```

If two documents can share the same date, add `_id` as a tie-breaker to the sort, the filter and the index.

## 8. Transactions

**Changing one document is always atomic**, even with ten operators and nested arrays. Good modelling therefore removes most needs for transactions.

When you do need several documents to change together, use a session. This places an order: it takes stock for every item and saves the order, or does nothing.

```js
function placeOrder(customerId, lines) {
  const session = db.getMongo().startSession();
  const shop = session.getDatabase("nosql_tutorial");    // use THIS inside the transaction
  let orderId;
  try {
    session.withTransaction(() => {
      const items = [];
      for (const line of lines) {
        const product = shop.products.findOneAndUpdate(
          { _id: line.productId, stock: { $gte: line.qty } },
          { $inc: { stock: -line.qty } }
        );
        if (!product) throw new Error("Product " + line.productId + " is missing or out of stock");
        items.push({ productId: product._id, name: product.name, qty: line.qty, price: product.price });
      }
      orderId = shop.orders.insertOne(
        { customerId, status: "pending", orderedAt: new Date(), items }
      ).insertedId;
    });
    return orderId;
  } finally {
    session.endSession();
  }
}

const newOrder = placeOrder(6, [{ productId: 4, qty: 2 }, { productId: 8, qty: 1 }]);

db.orders.findOne({ _id: newOrder }, { _id: 0, customerId: 1, items: 1 })
```
```text
{
  customerId: 6,
  items: [
    { productId: 4, name: 'Speaker', qty: 2, price: 80 },
    { productId: 8, name: 'USB Cable', qty: 1, price: 10 }
  ]
}
```

```js
placeOrder(6, [{ productId: 8, qty: 1 }, { productId: 7, qty: 1 }])   // fails
```
```text
Uncaught Error: Product 7 is missing or out of stock
```

```js
db.products.findOne({ _id: 8 }, { _id: 0, name: 1, stock: 1 })   // 199: only the first order counted
```
```text
{ name: 'USB Cable', stock: 199 }
```

`withTransaction` **retries** on temporary conflicts, so the function inside may run more than once. Don't send emails from it. Keep transactions short (they're cancelled after 60 seconds by default).

### Without a transaction: optimistic locking

Read a version number, then update only if it hasn't changed:

```js
db.products.updateOne({ _id: 1 }, { $set: { version: 1 } })

const p = db.products.findOne({ _id: 1 });

db.products.updateOne(
  { _id: 1, version: p.version },                          // nobody changed it since I read it
  { $set: { price: 1450 }, $inc: { version: 1 } }
).modifiedCount                                            // 0 = someone was faster: read again and retry
```
```text
1
```

### How safe is a write?

| Setting | Meaning |
|---|---|
| write concern `w: "majority"` (default) | most servers have it, so a crash won't lose it |
| write concern `w: 1` | only the primary has it: faster, but it can be lost |
| read preference `secondary` | reads from copies, which may be slightly behind |

## 9. Functions and procedures

MongoDB has no `CREATE PROCEDURE`. You have three replacements:

**1. Application code.** `placeOrder` in chapter 8 is what a procedure would be in SQL. Keep such functions in one shared module so that every caller follows the same rules.

**2. Expressions inside the database.** They run next to the data. An update can use a pipeline too, so it can calculate from other fields:

```js
db.products.updateMany(
  { category: "laptops" },
  [                                                        // [ ] = pipeline update
    { $set: {
        level: { $switch: {
          branches: [
            { case: { $eq: ["$stock", 0] }, then: "sold out" },
            { case: { $lt: ["$stock", 12] }, then: "low" },
          ],
          default: "ok",
        } },
        salePrice: { $round: [{ $multiply: ["$price", 0.9] }, 2] },
    } },
  ]
)

db.products.find({ category: "laptops" }, { _id: 0, name: 1, stock: 1, level: 1, salePrice: 1 })
```
```text
[
  { name: 'Laptop Pro', stock: 10, level: 'low', salePrice: 1305 },
  { name: 'Laptop Air', stock: 15, level: 'ok', salePrice: 900 }
]
```

**3. Views: saved queries.** They store no data and are always current:

```js
db.createView("order_totals", "orders", [
  { $match: { status: { $ne: "cancelled" } } },
  { $project: {
      customerId: 1,
      status: 1,
      total: { $sum: { $map: { input: "$items", in: { $multiply: ["$$this.qty", "$$this.price"] } } } },
  } },
])

db.order_totals.find({ total: { $gt: 1000 } }).sort({ _id: 1 })
```
```text
[
  { _id: 1, customerId: 1, status: 'shipped', total: 1520 },
  { _id: 4, customerId: 3, status: 'shipped', total: 1200 },
  { _id: 7, customerId: 3, status: 'paid', total: 1500 }
]
```

`$function` can run JavaScript in a query, but it's slow, and server-side JavaScript is deprecated as of MongoDB 8.0. Use normal expressions.

## 10. Triggers: change streams

A **change stream** is a live feed of changes. Your program listens and reacts. It needs a replica set, which the setup created.

| SQL trigger | Change stream |
|---|---|
| runs inside the transaction | runs afterwards, in your own program |
| can reject the change | can't (use schema validation for that) |
| slows down the write | doesn't |
| always runs | runs only while your program does, but can resume where it stopped |

```js
db.runCommand({ collMod: "employees", changeStreamPreAndPostImages: { enabled: true } }).ok   // keep the "before" version

const stream = db.employees.watch(
  [{ $match: { operationType: "update" } }],
  { fullDocumentBeforeChange: "whenAvailable" }
);

db.employees.updateOne({ name: "Liam" }, { $set: { salary: 4300 } })

const change = stream.tryNext();

db.audit_log.insertOne({
  action: change.operationType,
  employeeId: change.documentKey._id,
  before: change.fullDocumentBeforeChange.salary,
  after: change.updateDescription.updatedFields.salary,
})

db.audit_log.findOne({}, { _id: 0 })
```
```text
{ action: 'update', employeeId: 6, before: 4000, after: 4300 }
```

```js
stream.close()
```

A real listener is a small service that remembers its place. This sketch uses the Node.js driver:

```js
const saved = await db.collection("stream_state").findOne({ _id: "audit" });
const stream = db.collection("employees").watch([], saved ? { resumeAfter: saved.token } : {});

for await (const change of stream) {
  await handle(change);                    // must be safe to run twice
  await db.collection("stream_state").updateOne(
    { _id: "audit" }, { $set: { token: change._id } }, { upsert: true }
  );
}
```

If it crashes between `handle` and saving the token, it sees that change again. That's why `handle` must give the same result when it runs twice.

MongoDB Atlas, the hosted version, can also run Triggers for you.

## 11. Batch processing

### Insert many, and don't stop at a bad one

```js
try {
  db.customers.insertMany(
    [
      { _id: 101, name: "Ivy Chen", email: "ivy@example.com" },
      { _id: 102, name: "Copycat",  email: "ana@example.com" },    // duplicate email
      { _id: 103, name: "Jon Bell", email: "jon@example.com" },
    ],
    { ordered: false }                                             // keep going after an error
  );
} catch (e) {
  print("inserted " + e.result.insertedCount + ", failed " + e.writeErrors.length);
}
```
```text
inserted 2, failed 1
```

With `ordered: true`, the default, it stops at the first error, and Jon isn't inserted.

### Mixed operations in one trip

```js
const result = db.products.bulkWrite([
  { updateOne: { filter: { _id: 6 }, update: { $inc: { stock: 25 } } } },
  { updateOne: { filter: { name: "Toaster" }, update: { $set: { price: 45, stock: 30, category: "kitchen" } }, upsert: true } },
  { updateMany: { filter: { stock: 0 }, update: { $set: { soldOut: true } } } },
  { deleteOne: { filter: { name: "No such product" } } },
], { ordered: false });

({ modified: result.modifiedCount, upserted: result.upsertedCount, deleted: result.deletedCount })
```
```text
{ modified: 2, upserted: 1, deleted: 0 }
```

Drivers split big batches for you, but send a few thousand operations at a time to keep memory use low.

### Delete in chunks

```js
function purgeEvents(before, batchSize) {
  let total = 0;
  while (true) {
    const ids = db.events.find({ createdAt: { $lt: before } }, { _id: 1 })
      .sort({ createdAt: 1 }).limit(batchSize).toArray().map((d) => d._id);
    if (ids.length === 0) break;
    total += db.events.deleteMany({ _id: { $in: ids } }).deletedCount;
    print("deleted " + total + " so far");
    sleep(50);                              // let other work through
  }
}

db.events.createIndex({ createdAt: 1 })

purgeEvents(new Date("2026-01-10"), 5000)
```
```text
deleted 5000 so far
deleted 10000 so far
deleted 12959 so far
```

To delete old data regularly, a TTL index ([chapter 12](#12-caching-in-mongodb)) does it with no code.

### A job queue with several workers

```js
db.jobs.insertMany([
  { _id: 1, task: "email 1", status: "queued" },
  { _id: 2, task: "email 2", status: "queued" },
])

db.jobs.findOneAndUpdate(
  { status: "queued" },
  { $set: { status: "running", startedAt: new Date(), worker: "w1" } },
  { sort: { _id: 1 }, returnDocument: "after", projection: { startedAt: 0 } }
)
```
```text
{ _id: 1, task: 'email 1', status: 'running', worker: 'w1' }
```

Two workers can't take the same job. Add a second task that re-queues jobs whose `startedAt` is too old, because their worker probably crashed.

## 12. Caching in MongoDB

MongoDB keeps recently used data and indexes in memory by itself. The goal is for your indexes and busy data to fit in RAM. Beyond that, you have three tools.

### TTL index: documents that delete themselves

```js
db.cache.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })   // delete once expiresAt has passed

function cached(key, seconds, compute) {
  const hit = db.cache.findOne({ _id: key, expiresAt: { $gt: new Date() } });
  if (hit) { print("cache hit"); return hit.value; }

  print("cache miss");
  const value = compute();
  db.cache.updateOne(
    { _id: key },
    { $set: { value, expiresAt: new Date(Date.now() + seconds * 1000) } },
    { upsert: true }
  );
  return value;
}

```

```js
const countPaid = () => db.orders.countDocuments({ status: "paid" });

cached("paid_orders", 300, countPaid)

cached("paid_orders", 300, countPaid)
```
```text
cache miss
3

cache hit
3
```

The cleanup runs about once a minute, so expired documents can stay a little longer. That's why the code also checks `expiresAt`. TTL indexes also suit sessions, login codes and old logs.

### Materialized view with `$merge`

```js
db.orders.aggregate([
  { $match: { status: { $ne: "cancelled" } } },
  { $unwind: "$items" },
  { $group: { _id: "$items.productId", name: { $first: "$items.name" }, units: { $sum: "$items.qty" } } },
  { $merge: { into: "product_sales", on: "_id", whenMatched: "replace", whenNotMatched: "insert" } },
])

db.product_sales.find().sort({ units: -1 }).limit(2)
```
```text
[
  { _id: 8, name: 'USB Cable', units: 8 },
  { _id: 4, name: 'Speaker', units: 4 }
]
```

Run it on a schedule. To save work, start with a `$match` on recently changed data. `$out` replaces the whole collection instead.

### Running totals with `$inc`

Update the total whenever you write, in the same transaction if it must never be wrong:

```js
db.product_sales.updateOne({ _id: 8 }, { $inc: { units: 3 } }, { upsert: true })

db.product_sales.findOne({ _id: 8 })
```
```text
{ _id: 8, name: 'USB Cable', units: 11 }
```

---

# Part 3: Redis

Redis keeps data **in memory**, so a command usually takes well under a millisecond on the server. Each key holds one value, and commands run **one at a time**, so every single command is atomic.

In the examples, lines starting with `>` are what you type, without the `>`. The rest is the reply.

## 13. Keys, strings and expiry

```text
> SET product:3:name "Headphones"
OK
> GET product:3:name
"Headphones"
> GET product:999:name
(nil)
> EXISTS product:3:name
(integer) 1
> DEL product:3:name
(integer) 1
```

`(nil)` means the key doesn't exist. Redis has no tables, so names do that job. The usual pattern is `type:id:field`.

**Counters** need no read first:

```text
> SET stock:3 50
OK
> DECRBY stock:3 2
(integer) 48
> INCR page:home:views
(integer) 1
```

**Expiry** makes Redis a great cache:

```text
> SET login:code:ana 483920 EX 300
OK
> TTL login:code:ana
(integer) 300
> SET login:code:ana 111111 NX
(nil)
> SET login:code:ana 222222 KEEPTTL
OK
> PERSIST login:code:ana
(integer) 1
> TTL login:code:ana
(integer) -1
```

| Option | Meaning |
|---|---|
| `EX 300` / `PX 300` | expires in 300 seconds / milliseconds |
| `NX` | only if the key doesn't exist (that's why it replied `(nil)`) |
| `XX` | only if it does exist |
| `KEEPTTL` | keep the current expiry |

`TTL` replies `-1` for "never expires" and `-2` for "no such key". **Trap:** a plain `SET` removes the expiry, so add `EX` or `KEEPTTL` each time.

## 14. Data types

| Type | Like | Use it for |
|---|---|---|
| String | one value | cached JSON, counters, flags |
| Hash | a small object | sessions, user profiles |
| List | a line of people | simple queues, "latest 10" |
| Set | a bag with no duplicates | tags, unique visitors |
| Sorted set | a set with scores | leaderboards, schedules, rate limits |
| Stream | a log you can replay | reliable queues, events |

### Hash

```text
> HSET cart:ana product:3 2 product:8 1
(integer) 2
> HINCRBY cart:ana product:3 1
(integer) 3
> HGET cart:ana product:3
"3"
> HGETALL cart:ana
1) "product:3"
2) "3"
3) "product:8"
4) "1"
```

From Redis 7.4, single fields can expire too:

```text
> HEXPIRE cart:ana 600 FIELDS 1 product:8
1) (integer) 1
```

### List

```text
> LPUSH recent:ana product:1
(integer) 1
> LPUSH recent:ana product:3
(integer) 2
> LPUSH recent:ana product:5
(integer) 3
> LTRIM recent:ana 0 1
OK
> LRANGE recent:ana 0 -1
1) "product:5"
2) "product:3"
```

Push, then trim, and the list never grows past 2 items. `-1` means "the last one".

### Set

```text
> SADD tag:music product:3 product:4
(integer) 2
> SADD tag:wireless product:3 product:4 product:9
(integer) 3
> SADD tag:music product:3
(integer) 0
> SINTER tag:music tag:wireless
1) "product:3"
2) "product:4"
> SISMEMBER tag:music product:9
(integer) 0
```

The third `SADD` replied `0`, because product 3 was already there. `SUNION` and `SDIFF` also exist.

### Sorted set

```text
> ZADD spenders 2040 ana 470 ben 2700 chi 160 elif
(integer) 4
> ZINCRBY spenders 500 ben
"970"
> ZRANGE spenders 0 2 REV WITHSCORES
1) "chi"
2) "2700"
3) "ana"
4) "2040"
5) "ben"
6) "970"
> ZREVRANK spenders ben
(integer) 2
> ZRANGE spenders 1000 +inf BYSCORE
1) "ana"
2) "chi"
```

The rank starts at 0, so Ben is third.

### Special types

```text
# HyperLogLog: count unique items in about 12 KB at most, with an error of about 1%
> PFADD visitors:today ana ben ana chi
(integer) 1
> PFCOUNT visitors:today
(integer) 3

# Bitmap: one bit per user id, tiny and fast
> SETBIT active:today 42 1
(integer) 0
> BITCOUNT active:today
(integer) 1

# Geo: find what's nearby
> GEOADD shops -3.7038 40.4168 madrid -0.1276 51.5072 london
(integer) 2
> GEOSEARCH shops FROMLONLAT 2.3522 48.8566 BYRADIUS 500 km ASC WITHDIST
1) 1) "london"
   2) "343.6269"
```

## 15. Transactions, scripts and functions

### MULTI / EXEC: run a group with nothing in between

```text
> SET stock:4 40
OK
> MULTI
OK
> DECRBY stock:4 2
QUEUED
> RPUSH shipments speaker
QUEUED
> EXEC
1) (integer) 38
2) (integer) 1
```

**There's no rollback.** If one command fails while running, the others still count:

```text
> SET name:ana Ana
OK
> MULTI
OK
> INCR name:ana
QUEUED
> SET other done
QUEUED
> EXEC
1) (error) ERR value is not an integer or out of range
2) OK
> GET other
"done"
```

### WATCH: optimistic locking

`WATCH key`, read it, then `MULTI ... EXEC`. If anyone changed the key in between, `EXEC` replies `(nil)`, nothing runs, and you try again.

### Lua: when you need to decide

A script can read a value and act on it as one atomic step. `KEYS` and `ARGV` are its inputs:

```text
> EVAL "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end" 1 name:ana Ana
(integer) 1
```

### Functions: Redis's stored procedures

From Redis 7, functions have names and are saved with your data. This is [03_redis_functions.lua](03_redis_functions.lua):

```lua
#!lua name=shop

-- Server-side functions for the Redis chapters of NOSQL_GUIDE.md (Redis 7+).
-- Each function runs from start to finish with no other command in between.

-- Take stock only if there is enough. Returns the new stock, or -1.
redis.register_function('take_stock', function(keys, args)
    local qty   = tonumber(args[1])
    local stock = tonumber(redis.call('GET', keys[1]) or '0')
    if stock < qty then
        return -1
    end
    return redis.call('DECRBY', keys[1], qty)
end)

-- Allow at most args[1] calls per args[2] seconds. Returns 1 (allowed) or 0 (blocked).
redis.register_function('rate_limit', function(keys, args)
    local count = redis.call('INCR', keys[1])
    if count == 1 then
        redis.call('EXPIRE', keys[1], args[2])
    end
    if count > tonumber(args[1]) then
        return 0
    end
    return 1
end)

-- Release a lock only if we still own it. Returns 1 (released) or 0.
redis.register_function('unlock', function(keys, args)
    if redis.call('GET', keys[1]) == args[1] then
        return redis.call('DEL', keys[1])
    end
    return 0
end)
```

Load it from your normal terminal:

```bash
docker exec -i nosql-redis redis-cli -x FUNCTION LOAD REPLACE < 03_redis_functions.lua
```

Call the functions with `FCALL name number-of-keys keys... args...`:

```text
> SET stock:3 3
OK
> FCALL take_stock 1 stock:3 2
(integer) 1
> FCALL take_stock 1 stock:3 2
(integer) -1
> GET stock:3
"1"
```

The second call replied `-1` and changed nothing: no overselling. The limiter allows 2 calls per 60 seconds:

```text
> FCALL rate_limit 1 limit:ana 2 60
(integer) 1
> FCALL rate_limit 1 limit:ana 2 60
(integer) 1
> FCALL rate_limit 1 limit:ana 2 60
(integer) 0
```

Keep scripts short, because **nothing else runs while a script does**.

## 16. Pub/Sub and notifications

**Pub/Sub** sends a message to everyone listening *right now*. Open two shells:

```text
Shell 1                                  Shell 2
> SUBSCRIBE news
1) "subscribe"
2) "news"
3) (integer) 1
                                         > PUBLISH news "sale starts"
                                         (integer) 1
1) "message"
2) "news"
3) "sale starts"
```

Messages aren't stored. If nobody is listening, they're lost. Use streams ([chapter 17](#17-batches-and-streams)) when every message matters.

**Keyspace notifications** are the closest thing Redis has to triggers. They publish a message when a key changes or expires:

```text
Shell 1                                              Shell 2
> CONFIG SET notify-keyspace-events Ex
OK
> SUBSCRIBE __keyevent@0__:expired
...
                                                     > SET cart:temp x EX 1
                                                     OK
1) "message"
2) "__keyevent@0__:expired"
3) "cart:temp"
```

`E` turns on key events, and `x` picks expiries. They're Pub/Sub too, so a listener that's offline misses them. An expiry is announced when Redis actually deletes the key, which can be a little late.

## 17. Batches and streams

### Many keys in one command

```text
> MSET price:1 1500 price:2 1000 price:3 200
OK
> MGET price:1 price:2 price:99
1) "1500"
2) "1000"
3) (nil)
```

### Pipelining: many commands in one trip

Most of the time in a Redis call is the network. A pipeline sends commands without waiting for each reply. Save this as `pipeline.mjs`, run `npm install redis`, then `node pipeline.mjs`:

```javascript
import { createClient } from "redis";
const redis = await createClient({ url: "redis://localhost:6380" }).connect();

let start = performance.now();
for (let i = 0; i < 10000; i++) await redis.set(`slow:${i}`, i);       // waits 10,000 times
const oneByOne = performance.now() - start;

start = performance.now();
const jobs = [];
for (let i = 0; i < 10000; i++) jobs.push(redis.set(`fast:${i}`, i));  // no waiting: sent together
await Promise.all(jobs);
const together = performance.now() - start;

console.log(`one by one: ${oneByOne.toFixed(0)} ms, pipelined: ${together.toFixed(0)} ms`);
await redis.quit();
```
```text
one by one: 1414 ms, pipelined: 121 ms
```

Over a real network, the gap is much bigger. A pipeline isn't a transaction: other clients' commands can run in between.

To load a file of commands, use `redis-cli --pipe < commands.txt`.

### Never use KEYS on a live server

`KEYS *` blocks everything while it looks at every key. `SCAN` does a little at a time:

```text
> SCAN 0 MATCH price:* COUNT 1000
1) "9008"
2) (empty array)
```

The first value is where to continue. Repeat with it until it's `0`; it often isn't after one call. To delete big keys, use `UNLINK`, which frees memory in the background, instead of `DEL`.

### Streams: a reliable job queue

```text
> XADD orders:paid * orderId 6 total 110
"1797912321215-0"
> XADD orders:paid * orderId 7 total 1500
"1797912321229-0"
> XGROUP CREATE orders:paid mailers 0
OK
> XREADGROUP GROUP mailers worker1 COUNT 1 STREAMS orders:paid >
1) 1) "orders:paid"
   2) 1) 1) "1797912321215-0"
         2) 1) "orderId"
            2) "6"
            3) "total"
            4) "110"
> XREADGROUP GROUP mailers worker2 COUNT 1 STREAMS orders:paid >
1) 1) "orders:paid"
   2) 1) 1) "1797912321229-0"
         2) 1) "orderId"
            2) "7"
            3) "total"
            4) "1500"
> XPENDING orders:paid mailers
1) (integer) 2
2) "1797912321215-0"
3) "1797912321229-0"
4) 1) 1) "worker1"
      2) "1"
   2) 1) "worker2"
      2) "1"
```

Each worker got a different message. A message stays **pending** until the worker confirms it with `XACK orders:paid mailers <id>`. If a worker crashes, another takes over its messages with `XAUTOCLAIM`. So a message can be handled twice, and your handler must cope with that.

Keep the stream from growing forever with `XADD orders:paid MAXLEN ~ 10000 * ...`.

## 18. Caching patterns

### Cache-aside: the one you'll use most

```text
read:   look in Redis → found? return it
                      → not found? read the database, store in Redis with an expiry, return it
write:  change the database FIRST → then delete the key from Redis
```

This example puts Redis in front of MongoDB. Run `npm install mongodb redis` first:

```javascript
import { MongoClient } from "mongodb";
import { createClient } from "redis";

const mongo = await new MongoClient("mongodb://localhost:27017/?replicaSet=rs0").connect();
const redis = await createClient({ url: "redis://localhost:6380" }).connect();
const products = mongo.db("nosql_tutorial").collection("products");

async function getProduct(id) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached !== null) return { from: "cache", product: JSON.parse(cached) };

  const product = await products.findOne({ _id: id }, { projection: { _id: 0, name: 1, price: 1 } });
  const seconds = product ? 300 + Math.floor(Math.random() * 60) : 30;   // random part: see "avalanche"
  await redis.set(key, JSON.stringify(product), { EX: seconds });        // also stores "not found"
  return { from: "database", product };
}

async function setPrice(id, price) {
  await products.updateOne({ _id: id }, { $set: { price } });            // 1. the database
  await redis.del(`product:${id}`);                                      // 2. then the cache
}

console.log(await getProduct(3));
console.log(await getProduct(3));
await setPrice(3, 180);
console.log(await getProduct(3));
console.log(await getProduct(999), await getProduct(999));

await redis.quit();
await mongo.close();
```
```text
{ from: 'database', product: { name: 'Headphones', price: 200 } }
{ from: 'cache', product: { name: 'Headphones', price: 200 } }
{ from: 'database', product: { name: 'Headphones', price: 180 } }
{ from: 'database', product: null } { from: 'cache', product: null }
```

### Other patterns

| Pattern | How | Use when |
|---|---|---|
| Cache-aside | the app fills the cache on a miss | almost always |
| Write-through | write to the database and the cache together | reads must be fresh |
| Write-behind | write to the cache, save to the database later | huge write volume, and losing a little is acceptable |
| Refresh-ahead | renew popular keys before they expire | predictable hot keys |

### Classic cache problems

| Problem | What happens | Fix |
|---|---|---|
| Stale data | the cache shows an old value | delete on write **and** always set an expiry |
| Stampede | a hot key expires and 1,000 requests hit the database | let one rebuild it, using a lock |
| Avalanche | thousands of keys expire at once | add a random part to each expiry |
| Penetration | requests for ids that don't exist always reach the database | cache "not found" for a short time |
| Hot key | one key gets most of the traffic | also keep a copy in app memory for a second or two |

### A lock across servers

```text
> SET lock:report token-of-worker-1 NX PX 10000
OK
> SET lock:report token-of-worker-2 NX PX 10000
(nil)
> FCALL unlock 1 lock:report token-of-worker-2
(integer) 0
> FCALL unlock 1 lock:report token-of-worker-1
(integer) 1
```

Worker 2 couldn't take the lock, or release one it doesn't own. The expiry frees the lock if a worker crashes. If the work can outlast the expiry, two workers may run at once, so use this lock to avoid wasted work, not to protect money.

### When memory is full

Set a limit and a policy, or Redis can use up all the RAM:

```text
> CONFIG SET maxmemory 100mb
OK
> CONFIG SET maxmemory-policy allkeys-lru
OK
```

| Policy | When full |
|---|---|
| `noeviction` (default) | writes fail |
| `allkeys-lru` | removes the least recently used keys: a good cache default |
| `allkeys-lfu` | removes the least often used keys |
| `volatile-ttl` | removes keys with an expiry, those ending soonest first |

`CONFIG SET` is lost on restart. Put the settings in `redis.conf` to keep them.

### Can Redis lose data?

| Mode | On a crash you lose |
|---|---|
| RDB snapshots (on by default) | everything since the last snapshot, often minutes |
| AOF log (`appendonly yes`) | about 1 second by default |

Both off is fine for a pure cache. Even so, keep the truth in a main database.

---

# Part 4: Other databases

These are short tours: enough to recognise each one, read its queries and know its main rule.

## 19. Cassandra

Cassandra spreads data over many servers with no main server, so it takes huge numbers of writes and survives losing machines. Its language, CQL, looks like SQL but **has no joins**.

```bash
docker run -d --name nosql-cassandra -p 127.0.0.1:9042:9042 cassandra:5     # allow it about a minute to start
docker exec -it nosql-cassandra cqlsh
```

**Main rule: one table per query.** The primary key has two parts:

```text
PRIMARY KEY ((customer_id), ordered_on, order_id)
              └ partition key: which server     └ clustering columns: sort order inside the partition
```

```cql
CREATE KEYSPACE nosql_tutorial
WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1};   -- 1 copy: for learning only

CREATE TABLE nosql_tutorial.orders_by_customer (
    customer_id int,
    ordered_on  date,
    order_id    int,
    total       int,
    PRIMARY KEY ((customer_id), ordered_on, order_id)
) WITH CLUSTERING ORDER BY (ordered_on DESC, order_id DESC);

INSERT INTO nosql_tutorial.orders_by_customer (customer_id, ordered_on, order_id, total) VALUES (1, '2026-01-05', 1, 1520);
INSERT INTO nosql_tutorial.orders_by_customer (customer_id, ordered_on, order_id, total) VALUES (1, '2026-02-03', 3, 120);
INSERT INTO nosql_tutorial.orders_by_customer (customer_id, ordered_on, order_id, total) VALUES (1, '2026-03-21', 8, 400);

SELECT * FROM nosql_tutorial.orders_by_customer
WHERE customer_id = 1 AND ordered_on >= '2026-02-01';
```
```text
 customer_id | ordered_on | order_id | total
-------------+------------+----------+-------
           1 | 2026-03-21 |        8 |   400
           1 | 2026-02-03 |        3 |   120
(2 rows)
```

Without the partition key, it would have to ask every server, so it refuses:

```cql
SELECT * FROM nosql_tutorial.orders_by_customer WHERE total > 1000;  -- fails
```
```text
ERROR: Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING
```

Don't "fix" that with `ALLOW FILTERING`. Create a second table shaped for that query instead, and write to both:

```cql
CREATE TABLE nosql_tutorial.orders_by_id (order_id int PRIMARY KEY, customer_id int, total int);

BEGIN BATCH
    INSERT INTO nosql_tutorial.orders_by_id (order_id, customer_id, total) VALUES (9, 5, 160);
    INSERT INTO nosql_tutorial.orders_by_customer (customer_id, ordered_on, order_id, total) VALUES (5, '2026-03-25', 9, 160);
APPLY BATCH;

INSERT INTO nosql_tutorial.orders_by_id (order_id, customer_id, total) VALUES (9, 1, 1) IF NOT EXISTS;
```
```text
 [applied] | order_id | customer_id | total
-----------+----------+-------------+-------
 False     |        9 |           5 |   160
(1 row)
```

- **Batch** here means "all of these happen eventually". It's for keeping tables in step, **not** for loading data faster.
- `INSERT` is an upsert: it silently overwrites. `IF NOT EXISTS` checks first, but is much slower.
- `USING TTL 86400` makes a row delete itself after a day.
- Keep partitions under about 100 MB. For busy keys, add the month to the key: `((customer_id, month), ...)`.

## 20. DynamoDB

DynamoDB is Amazon's managed key-value and document store. You run no servers, and you pay for reads, writes and storage. You can try it locally:

```bash
docker run -d --name nosql-dynamo -p 127.0.0.1:8000:8000 amazon/dynamodb-local
npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb
```

Every item has a **partition key** (PK) and usually a **sort key** (SK). A common design puts related things in one table under the same PK, so one query gets them all:

| PK | SK | data |
|---|---|---|
| `CUSTOMER#1` | `PROFILE` | name |
| `CUSTOMER#1` | `ORDER#2026-01-05#1` | total |
| `CUSTOMER#1` | `ORDER#2026-02-03#3` | total |

```javascript
import { DynamoDBClient, CreateTableCommand, DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, BatchWriteCommand, QueryCommand, UpdateCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({
  endpoint: "http://localhost:8000", region: "local",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },     // fake, for the local version only
});
const db = DynamoDBDocumentClient.from(client);
const TableName = "shop";

await client.send(new DeleteTableCommand({ TableName })).catch(() => {});   // so you can run this again
await client.send(new CreateTableCommand({
  TableName,
  KeySchema: [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }],
  AttributeDefinitions: [{ AttributeName: "PK", AttributeType: "S" }, { AttributeName: "SK", AttributeType: "S" }],
  BillingMode: "PAY_PER_REQUEST",
}));

// Batch: at most 25 items per call
const items = [
  { PK: "CUSTOMER#1", SK: "PROFILE", name: "Ana Lopez" },
  { PK: "CUSTOMER#1", SK: "ORDER#2026-01-05#1", total: 1520 },
  { PK: "CUSTOMER#1", SK: "ORDER#2026-02-03#3", total: 120 },
  { PK: "PRODUCT#3", SK: "STOCK", qty: 1 },
];
await db.send(new BatchWriteCommand({ RequestItems: { [TableName]: items.map((Item) => ({ PutRequest: { Item } })) } }));

// Query: one partition, plus a condition on the sort key
const orders = await db.send(new QueryCommand({
  TableName,
  KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
  ExpressionAttributeValues: { ":pk": "CUSTOMER#1", ":prefix": "ORDER#" },
  ScanIndexForward: false,                                              // newest first
}));
console.log(orders.Items.map((o) => `${o.SK} ${o.total}`));

// Conditional update: never sell what you don't have
const takeOne = {
  TableName, Key: { PK: "PRODUCT#3", SK: "STOCK" },
  UpdateExpression: "SET qty = qty - :one",
  ConditionExpression: "qty >= :one",
  ExpressionAttributeValues: { ":one": 1 },
};
await db.send(new UpdateCommand(takeOne));
await db.send(new UpdateCommand(takeOne)).catch((e) => console.log("second sale:", e.name));

// Transaction: all or nothing
await db.send(new TransactWriteCommand({ TransactItems: [
  { Update: takeOne },
  { Put: { TableName, Item: { PK: "CUSTOMER#1", SK: "ORDER#2026-04-01#10", total: 200 } } },
] })).catch((e) => console.log("transaction:", e.name));
```
```text
[ 'ORDER#2026-02-03#3 120', 'ORDER#2026-01-05#1 1520' ]
second sale: ConditionalCheckFailedException
transaction: TransactionCanceledException
```

- **`Query`** reads one partition and is cheap. **`Scan`** reads the whole table and costs accordingly, so avoid it in an app.
- To search by something else, add a **GSI** (global secondary index), which is a copy of the table with a different key.
- **Triggers:** DynamoDB Streams call a Lambda function on every change. **Expiry:** a TTL attribute. **Cache:** DAX.
- Batch writes can come back partly done. Check `UnprocessedItems` and send those again.

## 21. Neo4j

A graph database stores **nodes** (things) and **relationships** (arrows between them). Its language, Cypher, draws the pattern you're looking for: `(node)-[:ARROW]->(node)`.

```bash
docker run -d --name nosql-neo4j -p 127.0.0.1:7474:7474 -p 127.0.0.1:7687:7687 -e NEO4J_AUTH=none neo4j:5
```

Open http://localhost:7474 and run:

```cypher
CREATE CONSTRAINT customer_name FOR (c:Customer) REQUIRE c.name IS UNIQUE;
CREATE CONSTRAINT product_name FOR (p:Product) REQUIRE p.name IS UNIQUE;

UNWIND [
  ['Ana', 'Laptop Pro'], ['Ana', 'USB Cable'], ['Ana', 'Headphones'], ['Ana', 'Coffee Maker'],
  ['Ben', 'Headphones'], ['Ben', 'Speaker'], ['Ben', 'Kettle'], ['Ben', 'USB Cable'],
  ['Chi', 'Laptop Air'], ['Chi', 'Headphones'], ['Chi', 'Laptop Pro'],
  ['Elif', 'Coffee Maker'], ['Elif', 'Kettle']
] AS row
MERGE (c:Customer {name: row[0]})          // MERGE = find it, or create it
MERGE (p:Product {name: row[1]})
MERGE (c)-[:BOUGHT]->(p);

MATCH (c:Customer {name: 'Elif'})-[:BOUGHT]->(p)
RETURN p.name AS product ORDER BY product;
```
```text
 product
--------------
 Coffee Maker
 Kettle
(2 rows)
```

**"People who bought Headphones also bought..."** is short here. In SQL it needs several joins:

```cypher
MATCH (:Product {name: 'Headphones'})<-[:BOUGHT]-(c)-[:BOUGHT]->(other)
RETURN other.name AS also_bought, count(c) AS buyers
ORDER BY buyers DESC, also_bought
LIMIT 3;
```
```text
 also_bought  | buyers
--------------+--------
 Laptop Pro   |      2
 USB Cable    |      2
 Coffee Maker |      1
(3 rows)
```

**How are two people connected?**

```cypher
MATCH path = shortestPath((:Customer {name: 'Chi'})-[:BOUGHT*..6]-(:Customer {name: 'Elif'}))
RETURN [n IN nodes(path) | n.name] AS connection;
```
```text
 connection
--------------------------------------------------
 ["Chi","Laptop Pro","Ana","Coffee Maker","Elif"]
(1 row)
```

`*..6` means "up to 6 steps". Always set a limit, or a big graph can take forever.

## 22. Elasticsearch

Elasticsearch finds text, even with typos, and ranks results by relevance. It's usually a **copy** of data that lives in another database.

```bash
docker run -d --name nosql-elastic -p 127.0.0.1:9200:9200 \
  -e discovery.type=single-node -e xpack.security.enabled=false -e ES_JAVA_OPTS="-Xms512m -Xmx512m" \
  docker.elastic.co/elasticsearch/elasticsearch:8.17.0
```

The **mapping** is the schema. `text` is split into words for searching, while `keyword` is kept whole for filters and counts:

```bash
curl -s -X PUT localhost:9200/products -H 'Content-Type: application/json' -d '{
  "mappings": { "properties": {
    "name":     { "type": "text" },
    "about":    { "type": "text", "analyzer": "english" },
    "category": { "type": "keyword" },
    "price":    { "type": "integer" }
  } }
}'
```

**Batch load** with `_bulk`: one line for the action, one line for the document.

```bash
curl -s -X POST 'localhost:9200/products/_bulk?refresh=true&filter_path=errors' -H 'Content-Type: application/x-ndjson' --data-binary '
{"index": {"_id": 1}}
{"name": "Laptop Pro", "about": "Powerful machine for working anywhere", "category": "laptops", "price": 1500}
{"index": {"_id": 2}}
{"name": "Laptop Air", "about": "Light laptop for travelling", "category": "laptops", "price": 1000}
{"index": {"_id": 3}}
{"name": "Headphones", "about": "Wireless sound for work and travel", "category": "audio", "price": 200}
{"index": {"_id": 4}}
{"name": "Speaker", "about": "Loud wireless sound for parties", "category": "audio", "price": 80}
'
```
```text
{"errors":false}
```

Search with a typo, plus a filter:

```bash
curl -s 'localhost:9200/products/_search?pretty&filter_path=hits.hits._score,hits.hits._source.name' -H 'Content-Type: application/json' -d '{
  "query": { "bool": {
    "must":   [ { "multi_match": { "query": "wirless travel", "fields": ["name^3", "about"], "fuzziness": "AUTO" } } ],
    "filter": [ { "range": { "price": { "lte": 1000 } } } ]
  } }
}'
```
```text
{
  "hits" : {
    "hits" : [
      {
        "_score" : 1.253098,
        "_source" : {
          "name" : "Headphones"
        }
      },
      {
        "_score" : 0.7549127,
        "_source" : {
          "name" : "Laptop Air"
        }
      },
      {
        "_score" : 0.5783529,
        "_source" : {
          "name" : "Speaker"
        }
      }
    ]
  }
}
```

`must` affects the score. `filter` only says yes or no, and it can be cached, so it's faster. `name^3` makes a match in the name count three times as much.

**Aggregations** are its `GROUP BY`:

```bash
curl -s 'localhost:9200/products/_search?pretty&filter_path=aggregations.by_category.buckets' -H 'Content-Type: application/json' -d '{
  "size": 0,
  "aggs": { "by_category": { "terms": { "field": "category" }, "aggs": { "avg_price": { "avg": { "field": "price" } } } } }
}'
```
```text
{
  "aggregations" : {
    "by_category" : {
      "buckets" : [
        {
          "key" : "audio",
          "doc_count" : 2,
          "avg_price" : {
            "value" : 140.0
          }
        },
        {
          "key" : "laptops",
          "doc_count" : 2,
          "avg_price" : {
            "value" : 1250.0
          }
        }
      ]
    }
  }
}
```

New documents become searchable after about 1 second. That's why the load above used `refresh=true`, which you should avoid in busy systems.

---

# Part 5: Running it and practice

## 23. Scaling and consistency

| Word | Meaning |
|---|---|
| **Replication** | copies of the *same* data on several servers: survives failures, serves more reads |
| **Sharding** (partitioning) | *different* data on each server: more storage, more writes |
| **Quorum** | more than half of the copies must agree |
| **Eventual consistency** | copies may differ for a moment, but end up the same |

**CAP in one sentence:** when servers can't reach each other, a system must either refuse some requests (stay **C**onsistent) or answer with possibly old data (stay **A**vailable).

| Database | Copies | Splitting data | By default you read |
|---|---|---|---|
| MongoDB | replica set, one primary | sharding, by shard key | the latest, from the primary |
| Redis | primary and replicas (Sentinel or Cluster) | Cluster, 16,384 hash slots | the latest, from the primary |
| Cassandra | every server is equal | built in, by partition key | one copy: may be old |
| DynamoDB | automatic | automatic, by partition key | may be old (`ConsistentRead: true` for the latest) |

With Cassandra you choose per query. If **copies written + copies read > total copies**, you always see the newest value. For example, with 3 copies, write 2 and read 2 (`QUORUM`).

### Choosing a shard or partition key

A good key has **many different values**, spreads traffic **evenly**, and **appears in most queries**.

| Key | Verdict |
|---|---|
| `country` | bad: few values, one giant shard |
| `createdAt` | bad: all new writes go to the same server |
| `customerId` | good, if customers are of similar size |
| `customerId` + month | good, also for very busy customers |

In Redis Cluster, commands that use several keys need them in the same slot. Put the shared part in braces: `cart:{ana}` and `orders:{ana}`.

## 24. Security

- **Turn on a password** and keep the port off the internet. Bots constantly look for open MongoDB, Redis and Elasticsearch servers, and wipe or steal the data.
- **Give each app its own user** with only the rights it needs (`db.createUser` in MongoDB, `ACL SETUSER` in Redis).
- **Use TLS** between servers, and test that your backups restore.

### NoSQL injection is real

If a login form accepts JSON, an attacker can send an *operator* instead of text:

```js
db.users.insertOne({ email: "ana@example.com", resetCode: "839201" })

const body = { email: "ana@example.com", resetCode: { $ne: null } };   // sent by the attacker

db.users.findOne({ email: body.email, resetCode: body.resetCode }, { _id: 0, email: 1 })
```
```text
{ email: 'ana@example.com' }
```

They got in without knowing the code. **Fix:** check that each input is the type you expect:

```js
function findUser(input) {
  if (typeof input.email !== "string" || typeof input.resetCode !== "string") {
    throw new Error("Invalid input");
  }
  return db.users.findOne({ email: input.email, resetCode: input.resetCode });
}

findUser(body)   // fails
```
```text
Uncaught Error: Invalid input
```

Never pass user input to `$where` or `$function`, or glue it into a Lua script. Send it as `ARGV`.

### Common mistakes

| Mistake | Better |
|---|---|
| Using MongoDB like SQL, with `$lookup` everywhere | embed what you read together |
| Arrays that grow forever | a separate collection |
| No indexes "because it's NoSQL" | index the fields you filter and sort by |
| Redis as the only copy of important data | a main database, with Redis in front |
| Keys with no expiry in a cache | always use `EX` |
| `KEYS *` on a live server | `SCAN` |
| Picking NoSQL "for scale" on day one | PostgreSQL goes a long way |

## 25. Exercises

Run `02_mongodb_setup.js` again first, so your data matches. Try each one before opening the answer.

**1. (Reading)** Find products tagged `music` that cost less than 100. Show only the name and price.

<details><summary>Answer</summary>

```js
db.products.find({ tags: "music", price: { $lt: 100 } }, { _id: 0, name: 1, price: 1 })
```
```text
[ { name: 'Speaker', price: 80 } ]
```

</details>

**2. (Updating)** Add one Kettle (id 6, price 40) to order 8, but only if the order is still pending. Use one statement.

<details><summary>Answer</summary>

The filter does the check, so nobody can change the status in between:

```js
db.orders.updateOne(
  { _id: 8, status: "pending" },
  { $push: { items: { productId: 6, name: "Kettle", qty: 1, price: 40 } } }
).modifiedCount
```
```text
1
```

</details>

**3. (Aggregation)** Which customers have never ordered?

<details><summary>Answer</summary>

```js
db.customers.aggregate([
  { $lookup: { from: "orders", localField: "_id", foreignField: "customerId", as: "orders" } },
  { $match: { orders: [] } },
  { $project: { name: 1 } },
])
```
```text
[ { _id: 6, name: 'Femi Ade' } ]
```

</details>

**4. (Aggregation)** Show the revenue per month, without cancelled orders. Use the original data, before exercise 2.

<details><summary>Answer</summary>

```js
db.orders.aggregate([
  { $match: { status: { $ne: "cancelled" } } },
  { $unwind: "$items" },
  { $group: {
      _id: { $dateToString: { date: "$orderedAt", format: "%Y-%m" } },
      revenue: { $sum: { $multiply: ["$items.qty", "$items.price"] } },
  } },
  { $sort: { _id: 1 } },
])
```
```text
[
  { _id: '2026-01', revenue: 1880 },
  { _id: '2026-02', revenue: 1320 },
  { _id: '2026-03', revenue: 2170 }
]
```

These match the monthly totals in chapter 9 of the SQL guide.

</details>

**5. (Indexes)** Make this read as few documents as possible: `db.events.find({ type: "cart", createdAt: { $gte: new Date("2026-03-10") } }).sort({ createdAt: 1 })`.

<details><summary>Answer</summary>

`type` is the equality. `createdAt` is both the sort and the range, so it goes second:

```js
db.events.createIndex({ type: 1, createdAt: 1 })

const stats = db.events.find(
  { type: "cart", createdAt: { $gte: new Date("2026-03-10") } }
).sort({ createdAt: 1 }).explain("executionStats").executionStats;

({ docsRead: stats.totalDocsExamined, returned: stats.nReturned })
```
```text
{ docsRead: 518, returned: 518 }
```

</details>

**6. (Modelling)** You're building a chat app. Should messages be embedded in the conversation document?

<details><summary>Answer</summary>

No. A conversation can grow forever, and would pass 16 MB. Put each message in its own collection with an index on `{ conversationId: 1, sentAt: -1 }`. You can still embed the *last* message in the conversation, because the conversation list always shows it (the subset pattern).

</details>

**7. (Redis)** Keep a "most viewed products" list. Record views of products 3, 5 and 3 again, then show the top 2.

<details><summary>Answer</summary>

```text
> ZINCRBY views 1 product:3
"1"
> ZINCRBY views 1 product:5
"1"
> ZINCRBY views 1 product:3
"2"
> ZRANGE views 0 1 REV WITHSCORES
1) "product:3"
2) "2"
3) "product:5"
4) "1"
```

</details>

**8. (Caching)** On a price change, a colleague updates Redis first and then the database. What can go wrong?

<details><summary>Answer</summary>

If the database update fails, the cache shows a price that was never saved. And if two changes happen at once, the cache can end up with the older one. Change the database first, then **delete** the key: the next read loads the true value. Always set an expiry as well, in case the delete fails.

</details>
