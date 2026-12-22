# SQL Guide: from first query to triggers, procedures, batches and caching

Every query runs against one small shop database, and every result shown is real output from **PostgreSQL 17**. Core SQL is nearly identical everywhere. The advanced parts (functions, procedures, triggers) differ by database, so [chapter 21](#21-mysql-and-sql-server-differences) shows the MySQL and SQL Server versions.

For quick recall, use [SQL_CHEATSHEET.md](SQL_CHEATSHEET.md).

## Contents

| Basics | Intermediate | Advanced |
|---|---|---|
| [1. Setup](#1-setup) | [8. CTEs and recursion](#8-ctes-and-recursion) | [13. Transactions and locks](#13-transactions-and-locks) |
| [2. Reading data](#2-reading-data) | [9. Window functions](#9-window-functions) | [14. Functions](#14-functions) |
| [3. Joins](#3-joins) | [10. CASE, text and dates](#10-case-text-and-dates) | [15. Procedures](#15-procedures) |
| [4. Grouping](#4-grouping) | [11. JSON](#11-json) | [16. Triggers](#16-triggers) |
| [5. Subqueries and sets](#5-subqueries-and-sets) | [12. Views](#12-views) | [17. Batch processing](#17-batch-processing) |
| [6. Changing data](#6-changing-data) | | [18. Indexes and EXPLAIN](#18-indexes-and-explain) |
| [7. Designing tables](#7-designing-tables) | | [19. Caching](#19-caching) |
| | | [20. Partitions and security](#20-partitions-and-security) |

Then: [21. MySQL and SQL Server differences](#21-mysql-and-sql-server-differences) and [22. Exercises with answers](#22-exercises).

**How to study:** type the queries instead of copying them, and guess the result before you run each one. Do one or two chapters a day, then answer that part of the cheat sheet's flash cards from memory.

---

# Part 1: Basics

## 1. Setup

You need PostgreSQL 14 or newer. With Docker:

```bash
docker run --name sqltut -e POSTGRES_PASSWORD=secret -p 127.0.0.1:5432:5432 -d postgres:17
sleep 5     # give the server time to start
docker cp 01_setup.sql sqltut:/tmp/setup.sql
docker exec -it sqltut psql -U postgres -f /tmp/setup.sql
docker exec -it sqltut psql -U postgres
```

At the start of **every session**, point SQL at the tutorial tables:

```sql
SET search_path TO sql_tutorial;
```

Broke something? Run `01_setup.sql` again. It rebuilds everything in the `sql_tutorial` schema.

```text
customers ──< orders ──< order_items >── products >── categories (a tree)
employees (each has a manager)           events (200,000 rows for speed tests)
```

`──<` means "one to many": one customer has many orders.

## 2. Reading data

```sql
SELECT name, price
FROM products
WHERE price > 50          -- keep only some rows
ORDER BY price DESC       -- sort, highest first
LIMIT 3;                  -- at most 3 rows
```
```text
 name       |   price
------------+---------
 Laptop Pro | 1500.00
 Laptop Air | 1000.00
 Headphones |  200.00
(3 rows)
```

### Filters

```sql
SELECT name, price, stock
FROM products
WHERE price BETWEEN 30 AND 200        -- both ends included
  AND category_id IN (4, 5, 6)
  AND name LIKE '%e%'                 -- % = any text, _ = one character
  AND NOT stock = 0
ORDER BY name;
```
```text
 name         |  price | stock
--------------+--------+-------
 Coffee Maker | 120.00 |    20
 Headphones   | 200.00 |    50
 Kettle       |  40.00 |    60
 Speaker      |  80.00 |    40
(4 rows)
```

`ILIKE` is PostgreSQL's case-insensitive `LIKE`.

### NULL means "unknown"

`NULL` is not zero or an empty string. Comparing anything with `NULL` gives `NULL`, and `WHERE` only keeps rows that are true.

```sql
SELECT name,
       city = NULL             AS wrong_test,   -- always NULL
       city IS NULL            AS right_test,
       COALESCE(city, 'n/a')   AS city_or_default
FROM customers
WHERE customer_id IN (4, 5);
```
```text
 name      | wrong_test | right_test | city_or_default
-----------+------------+------------+-----------------
 Dara Kim  |       NULL | f          | Seoul
 Elif Kaya |       NULL | t          | n/a
(2 rows)
```

### The order SQL really runs in

You write `SELECT` first, but it runs almost last:

```text
FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT
```

This explains two common errors:

- You can't use a `SELECT` alias in `WHERE`, because the alias doesn't exist yet. You can in `ORDER BY`.
- You can't use `SUM()` in `WHERE`, because groups don't exist yet. Use `HAVING`.

```sql
SELECT name, price * stock AS value FROM products WHERE value > 1000;  -- fails
```
```text
ERROR:  column "value" does not exist
```

## 3. Joins

| Join | Keeps |
|---|---|
| `INNER JOIN` (or just `JOIN`) | only rows that match on both sides |
| `LEFT JOIN` | every left row, with `NULL` where nothing matches |
| `RIGHT JOIN` | every right row (usually rewritten as a `LEFT JOIN`) |
| `FULL JOIN` | every row from both sides |
| `CROSS JOIN` | every possible combination |

```sql
SELECT o.order_id, c.name, p.name AS product, oi.quantity
FROM orders o
JOIN customers   c  ON c.customer_id = o.customer_id
JOIN order_items oi ON oi.order_id   = o.order_id
JOIN products    p  ON p.product_id  = oi.product_id
WHERE o.status = 'paid'
ORDER BY o.order_id, p.name;
```
```text
 order_id | name       | product      | quantity
----------+------------+--------------+----------
        6 | Ben Carter | Kettle       |        2
        6 | Ben Carter | USB Cable    |        3
        7 | Chi Nguyen | Laptop Pro   |        1
        9 | Elif Kaya  | Coffee Maker |        1
        9 | Elif Kaya  | Kettle       |        1
(5 rows)
```

**Find rows with no match** ("customers who never ordered"):

```sql
SELECT c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
```
```text
 name
----------
 Femi Ade
(1 row)
```

**Trap:** a `WHERE` condition on the right-hand table turns a `LEFT JOIN` into an inner join. Put the condition in `ON`:

```sql
SELECT c.name, o.order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
                  AND o.status = 'pending'     -- in ON, so every customer stays
ORDER BY c.customer_id;
```
```text
 name       | order_id
------------+----------
 Ana Lopez  |        8
 Ben Carter |     NULL
 Chi Nguyen |     NULL
 Dara Kim   |     NULL
 Elif Kaya  |     NULL
 Femi Ade   |     NULL
(6 rows)
```

**Self join:** a table joined to itself, here to find each person's manager:

```sql
SELECT e.name, m.name AS manager
FROM employees e
LEFT JOIN employees m ON m.employee_id = e.manager_id
ORDER BY e.employee_id
LIMIT 4;
```
```text
 name  | manager
-------+---------
 Grace | NULL
 Hugo  | Grace
 Ines  | Grace
 Jun   | Hugo
(4 rows)
```

**LATERAL join:** the right side can use columns from the left, like a "for each" loop. It's ideal for "latest N per group":

```sql
SELECT c.name, latest.order_id, latest.ordered_at::date
FROM customers c
CROSS JOIN LATERAL (
    SELECT order_id, ordered_at
    FROM orders o
    WHERE o.customer_id = c.customer_id
    ORDER BY ordered_at DESC
    LIMIT 1
) latest
ORDER BY c.customer_id;
```
```text
 name       | order_id | ordered_at
------------+----------+------------
 Ana Lopez  |        8 | 2026-03-21
 Ben Carter |        6 | 2026-03-02
 Chi Nguyen |        7 | 2026-03-09
 Dara Kim   |        5 | 2026-02-20
 Elif Kaya  |        9 | 2026-03-25
(5 rows)
```

## 4. Grouping

`GROUP BY` squeezes many rows into one row per group.

```sql
SELECT c.name,
       COUNT(DISTINCT o.order_id)      AS orders,
       SUM(oi.quantity * oi.unit_price) AS spent
FROM customers c
JOIN orders o       ON o.customer_id = c.customer_id
JOIN order_items oi ON oi.order_id   = o.order_id
WHERE o.status <> 'cancelled'                      -- filters rows, before grouping
GROUP BY c.customer_id, c.name
HAVING SUM(oi.quantity * oi.unit_price) > 500      -- filters groups, after grouping
ORDER BY spent DESC;
```
```text
 name       | orders |   spent
------------+--------+---------
 Chi Nguyen |      2 | 2700.00
 Ana Lopez  |      3 | 2040.00
(2 rows)
```

`COUNT(*)` counts rows, while `COUNT(column)` skips `NULL`s:

```sql
SELECT COUNT(*) AS all_rows, COUNT(city) AS with_city, COUNT(DISTINCT city) AS cities
FROM customers;
```
```text
 all_rows | with_city | cities
----------+-----------+--------
        6 |         5 |      4
(1 row)
```

`FILTER` aggregates only some of the rows, which makes pivot tables easy:

```sql
SELECT to_char(ordered_at, 'YYYY-MM')               AS month,
       COUNT(*)                                     AS total,
       COUNT(*) FILTER (WHERE status = 'shipped')   AS shipped,
       COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled
FROM orders
GROUP BY 1
ORDER BY 1;
```
```text
 month   | total | shipped | cancelled
---------+-------+---------+-----------
 2026-01 |     2 |       2 |         0
 2026-02 |     3 |       2 |         1
 2026-03 |     4 |       0 |         0
(3 rows)
```

`ROLLUP` adds subtotals. `GROUPING()` tells a total row apart from a real `NULL`:

```sql
SELECT CASE WHEN GROUPING(department) = 1 THEN 'TOTAL' ELSE department END AS department,
       SUM(salary) AS payroll
FROM employees
GROUP BY ROLLUP (department)
ORDER BY GROUPING(department), department;
```
```text
 department  |  payroll
-------------+----------
 Engineering | 22500.00
 Management  |  9000.00
 Sales       | 10000.00
 TOTAL       | 41500.00
(4 rows)
```

## 5. Subqueries and sets

```sql
-- One value: products above the average price
SELECT name, price
FROM products
WHERE price > (SELECT AVG(price) FROM products);
```
```text
 name       |   price
------------+---------
 Laptop Pro | 1500.00
 Laptop Air | 1000.00
(2 rows)
```

```sql
-- EXISTS: is there at least one match? It can stop at the first one.
SELECT name
FROM customers c
WHERE EXISTS (
    SELECT 1 FROM orders o
    WHERE o.customer_id = c.customer_id AND o.status = 'paid'
);
```
```text
 name
------------
 Ben Carter
 Chi Nguyen
 Elif Kaya
(3 rows)
```

**Trap:** `NOT IN` returns nothing if the list contains a `NULL`. Use `NOT EXISTS`.

```sql
SELECT
  (SELECT COUNT(*) FROM employees
   WHERE employee_id NOT IN (SELECT manager_id FROM employees))   AS not_in_count,
  (SELECT COUNT(*) FROM employees e
   WHERE NOT EXISTS (SELECT 1 FROM employees x
                     WHERE x.manager_id = e.employee_id))         AS not_exists_count;
```
```text
 not_in_count | not_exists_count
--------------+------------------
            0 |                3
(1 row)
```

Three people manage nobody, but `NOT IN` says zero because Grace's `manager_id` is `NULL`.

**Set operations** stack results vertically. The column counts and types must match.

| Operator | Result |
|---|---|
| `UNION ALL` | everything, duplicates kept (fastest) |
| `UNION` | everything, duplicates removed |
| `INTERSECT` | rows in both |
| `EXCEPT` | rows in the first but not the second |

```sql
SELECT customer_id FROM customers
EXCEPT
SELECT customer_id FROM orders;
```
```text
 customer_id
-------------
           6
(1 row)
```

## 6. Changing data

Practise inside a transaction: `BEGIN` starts it, and `ROLLBACK` undoes everything.

```sql
BEGIN;

INSERT INTO customers (name, email, city)
VALUES ('Gita Rao', 'gita@example.com', 'Pune'),
       ('Hal Roy',  'hal@example.com',  'Paris');     -- several rows at once

UPDATE products
SET price = price * 0.9
WHERE category_id = 4
RETURNING name, price;                                -- show what changed
```
```text
 name       |  price
------------+--------
 Headphones | 180.00
 Speaker    |  72.00
(2 rows)
```

```sql
UPDATE products p                                     -- update using another table
SET stock = p.stock - sold.qty
FROM (SELECT product_id, SUM(quantity) AS qty
      FROM order_items WHERE order_id = 8 GROUP BY product_id) sold
WHERE sold.product_id = p.product_id;

DELETE FROM customers WHERE email = 'hal@example.com';

ROLLBACK;                                             -- none of it happened
```

**Safety habit:** run `SELECT ... WHERE` first, check the rows, and only then change it to `UPDATE` or `DELETE`. Without a `WHERE`, every row is changed.

### Upsert: insert or update

```sql
INSERT INTO customers (name, email, city)
VALUES ('Ana Lopez', 'ana@example.com', 'Barcelona')
ON CONFLICT (email)                                   -- email already exists?
DO UPDATE SET city = EXCLUDED.city                    -- EXCLUDED = the row you tried to add
RETURNING customer_id, name, city;
```
```text
 customer_id | name      | city
-------------+-----------+-----------
           1 | Ana Lopez | Barcelona
(1 row)
```

`ON CONFLICT DO NOTHING` skips duplicates instead. Standard SQL also has `MERGE` (PostgreSQL 15+), which can insert, update and delete in one statement:

```sql
MERGE INTO products p
USING (VALUES ('Kettle', 25), ('Toaster', 30)) AS delivery(name, qty)
ON p.name = delivery.name
WHEN MATCHED THEN
    UPDATE SET stock = p.stock + delivery.qty
WHEN NOT MATCHED THEN
    INSERT (name, category_id, price, stock) VALUES (delivery.name, 6, 45, delivery.qty);

SELECT name, stock FROM products WHERE name IN ('Kettle', 'Toaster') ORDER BY name;
```
```text
 name    | stock
---------+-------
 Kettle  |    85
 Toaster |    30
(2 rows)
```

## 7. Designing tables

```sql
CREATE TABLE reviews (
    review_id   int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,         -- automatic id
    product_id  int  NOT NULL REFERENCES products ON DELETE CASCADE,  -- must exist
    customer_id int  NOT NULL REFERENCES customers,
    rating      int  NOT NULL CHECK (rating BETWEEN 1 AND 5),         -- rule
    body        text NOT NULL DEFAULT '',
    body_length int  GENERATED ALWAYS AS (length(body)) STORED,       -- computed
    UNIQUE (product_id, customer_id)                                  -- one review each
);

INSERT INTO reviews (product_id, customer_id, rating, body) VALUES (3, 2, 5, 'Great sound')
RETURNING review_id, rating, body_length;
```
```text
 review_id | rating | body_length
-----------+--------+-------------
         1 |      5 |          11
(1 row)
```

Constraints reject bad data no matter which app sends it:

```sql
INSERT INTO reviews (product_id, customer_id, rating) VALUES (3, 4, 9);  -- fails
```
```text
ERROR:  new row for relation "reviews" violates check constraint "reviews_rating_check"
DETAIL:  Failing row contains (2, 3, 4, 9, , 0).
```

Changing a table later:

```sql
ALTER TABLE reviews ADD COLUMN approved boolean NOT NULL DEFAULT false;
ALTER TABLE reviews RENAME COLUMN body TO comment;
ALTER TABLE reviews DROP COLUMN approved;
```

**Choosing types:** `numeric(10,2)` for money (never `float`, which rounds), `timestamptz` for moments in time, `text` for strings, `boolean` for yes/no, `bigint` for ids in big tables.

**Normalisation in one line:** store each fact once. A customer's city lives in `customers`, not on every order. `unit_price` in `order_items` isn't a duplicate, because it records the price *at the time of sale*.

---

# Part 2: Intermediate

## 8. CTEs and recursion

A CTE (`WITH`) names a step, so a long query reads from top to bottom.

```sql
WITH order_totals AS (
    SELECT order_id, SUM(quantity * unit_price) AS total
    FROM order_items
    GROUP BY order_id
),
big_orders AS (
    SELECT * FROM order_totals WHERE total >= 1000
)
SELECT o.order_id, c.name, b.total
FROM big_orders b
JOIN orders o    USING (order_id)
JOIN customers c USING (customer_id)
ORDER BY o.order_id;
```
```text
 order_id | name       |   total
----------+------------+---------
        1 | Ana Lopez  | 1520.00
        4 | Chi Nguyen | 1200.00
        7 | Chi Nguyen | 1500.00
(3 rows)
```

**Recursive CTEs** walk trees such as org charts, categories and folders. They have a starting query, then `UNION ALL`, then a query that refers to itself:

```sql
WITH RECURSIVE org AS (
    SELECT employee_id, name, 1 AS level, name AS path     -- start: the boss
    FROM employees
    WHERE manager_id IS NULL

    UNION ALL

    SELECT e.employee_id, e.name, org.level + 1, org.path || ' > ' || e.name
    FROM employees e
    JOIN org ON e.manager_id = org.employee_id             -- next level down
)
SELECT level, path FROM org ORDER BY path;
```
```text
 level | path
-------+---------------------------
     1 | Grace
     2 | Grace > Hugo
     3 | Grace > Hugo > Jun
     4 | Grace > Hugo > Jun > Mona
     3 | Grace > Hugo > Kira
     2 | Grace > Ines
     3 | Grace > Ines > Liam
(7 rows)
```

If the data could contain a loop, add a guard such as `WHERE org.level < 20`.

## 9. Window functions

`GROUP BY` merges rows. A window function keeps every row and adds a calculation across related rows.

```text
function() OVER (PARTITION BY group  ORDER BY sort  ROWS BETWEEN ... AND ...)
```

```sql
SELECT name, department, salary,
       ROW_NUMBER() OVER w AS row_num,      -- 1,2,3,4 always unique
       RANK()       OVER w AS rank,         -- ties share, then it skips
       DENSE_RANK() OVER w AS dense_rank,   -- ties share, no skip
       ROUND(salary - AVG(salary) OVER (PARTITION BY department)) AS vs_avg
FROM employees
WHERE department = 'Engineering'
WINDOW w AS (PARTITION BY department ORDER BY salary DESC)
ORDER BY row_num;
```
```text
 name | department  |  salary | row_num | rank | dense_rank | vs_avg
------+-------------+---------+---------+------+------------+--------
 Hugo | Engineering | 7000.00 |       1 |    1 |          1 |   1375
 Jun  | Engineering | 5500.00 |       2 |    2 |          2 |   -125
 Kira | Engineering | 5500.00 |       3 |    2 |          2 |   -125
 Mona | Engineering | 4500.00 |       4 |    4 |          3 |  -1125
(4 rows)
```

**Top N per group.** Windows run after `WHERE`, so filter in an outer query:

```sql
SELECT department, name, salary
FROM (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY department
                                 ORDER BY salary DESC, employee_id) AS rn
    FROM employees
) ranked
WHERE rn = 1
ORDER BY department;
```
```text
 department  | name  |  salary
-------------+-------+---------
 Engineering | Hugo  | 7000.00
 Management  | Grace | 9000.00
 Sales       | Ines  | 6000.00
(3 rows)
```

**Running total and comparison with the previous row:**

```sql
WITH monthly AS (
    SELECT to_char(o.ordered_at, 'YYYY-MM') AS month,
           SUM(oi.quantity * oi.unit_price) AS revenue
    FROM orders o
    JOIN order_items oi USING (order_id)
    WHERE o.status <> 'cancelled'
    GROUP BY 1
)
SELECT month, revenue,
       SUM(revenue) OVER (ORDER BY month)           AS running_total,
       revenue - LAG(revenue) OVER (ORDER BY month) AS change
FROM monthly
ORDER BY month;
```
```text
 month   | revenue | running_total |  change
---------+---------+---------------+---------
 2026-01 | 1880.00 |       1880.00 |    NULL
 2026-02 | 1320.00 |       3200.00 | -560.00
 2026-03 | 2170.00 |       5370.00 |  850.00
(3 rows)
```

`LAG` looks back and `LEAD` looks ahead. For a moving average of 3 rows: `AVG(x) OVER (ORDER BY day ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)`.

## 10. CASE, text and dates

```sql
SELECT name,
       CASE WHEN stock = 0  THEN 'sold out'
            WHEN stock < 20 THEN 'low'
            ELSE 'ok'
       END AS availability,
       ROUND(price / NULLIF(stock, 0), 2) AS price_per_unit   -- NULLIF avoids division by zero
FROM products
WHERE product_id IN (1, 3, 7)
ORDER BY product_id;
```
```text
 name       | availability | price_per_unit
------------+--------------+----------------
 Laptop Pro | low          |         150.00
 Headphones | ok           |           4.00
 Desk Lamp  | sold out     |           NULL
(3 rows)
```

```sql
SELECT upper(name)                           AS upper,
       split_part(name, ' ', 2)              AS last_name,
       split_part(email, '@', 2)             AS domain,
       name || ' <' || email || '>'          AS joined,
       regexp_replace(name, '[aeiou]', '*', 'g') AS masked
FROM customers
WHERE customer_id = 2;
```
```text
 upper      | last_name | domain      | joined                       | masked
------------+-----------+-------------+------------------------------+------------
 BEN CARTER | Carter    | example.com | Ben Carter <ben@example.com> | B*n C*rt*r
(1 row)
```

```sql
SELECT date '2026-03-31' + interval '1 month'                         AS plus_month,
       date '2026-03-31' - date '2026-03-01'                          AS days_between,
       date_trunc('month', timestamp '2026-03-21 15:30')              AS month_start,
       extract(isodow FROM date '2026-03-21')                         AS weekday_mon_1,
       to_char(date '2026-03-21', 'DD Mon YYYY')                      AS formatted;
```
```text
 plus_month          | days_between | month_start         | weekday_mon_1 | formatted
---------------------+--------------+---------------------+---------------+-------------
 2026-04-30 00:00:00 |           30 | 2026-03-01 00:00:00 |             6 | 21 Mar 2026
(1 row)
```

**Date range trap:** use `>= start AND < next_start`, not `BETWEEN`. `BETWEEN '2026-03-01' AND '2026-03-31'` misses almost all of March 31, because the end means midnight at the *start* of that day.

**Fill gaps** with `generate_series`:

```sql
SELECT d::date AS day, COUNT(o.order_id) AS orders
FROM generate_series(date '2026-03-20', date '2026-03-25', interval '1 day') AS d
LEFT JOIN orders o ON o.ordered_at::date = d::date
GROUP BY d
ORDER BY d;
```
```text
 day        | orders
------------+--------
 2026-03-20 |      0
 2026-03-21 |      1
 2026-03-22 |      0
 2026-03-23 |      0
 2026-03-24 |      0
 2026-03-25 |      1
(6 rows)
```

## 11. JSON

`jsonb` suits data whose shape varies. If you filter on a field all the time, make it a normal column.

```sql
SELECT name,
       attributes -> 'tags'              AS tags_json,   -- ->  returns JSON
       attributes ->> 'ram_gb'           AS ram_text,    -- ->> returns text
       (attributes ->> 'ram_gb')::int * 2 AS doubled
FROM products
WHERE attributes @> '{"tags": ["work"]}'                 -- @> means "contains"
ORDER BY product_id;
```
```text
 name       | tags_json           | ram_text | doubled
------------+---------------------+----------+---------
 Laptop Pro | ["work", "premium"] |       32 |      64
 Laptop Air | ["work", "light"]   |       16 |      32
(2 rows)
```

```sql
-- JSON array to rows, then rows back to JSON
SELECT tag, jsonb_agg(p.name ORDER BY p.name) AS products
FROM products p
CROSS JOIN LATERAL jsonb_array_elements_text(p.attributes -> 'tags') AS tag
GROUP BY tag
ORDER BY tag;
```
```text
 tag     | products
---------+------------------------------
 light   | ["Laptop Air"]
 music   | ["Headphones", "Speaker"]
 party   | ["Speaker"]
 premium | ["Laptop Pro"]
 work    | ["Laptop Air", "Laptop Pro"]
(5 rows)
```

```sql
UPDATE products
SET attributes = jsonb_set(attributes, '{colour}', '"black"')
WHERE product_id = 7
RETURNING name, attributes;
```
```text
 name      | attributes
-----------+---------------------
 Desk Lamp | {"colour": "black"}
(1 row)
```

## 12. Views

A view is a saved query. It stores no data and is always up to date.

```sql
CREATE VIEW order_summary AS
SELECT o.order_id, o.customer_id, o.status, o.ordered_at,
       SUM(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN order_items oi USING (order_id)
GROUP BY o.order_id;

SELECT order_id, status, total FROM order_summary WHERE total > 1000 ORDER BY order_id;
```
```text
 order_id | status  |   total
----------+---------+---------
        1 | shipped | 1520.00
        4 | shipped | 1200.00
        7 | paid    | 1500.00
(3 rows)
```

A **materialized** view does store its result. It appears in [chapter 19](#19-caching).

---

# Part 3: Advanced

## 13. Transactions and locks

A transaction makes several statements succeed or fail **together**. The classic promise is **ACID**: Atomic (all or nothing), Consistent (constraints hold), Isolated (others don't see half-done work), Durable (a commit survives a crash).

```sql
BEGIN;
UPDATE products SET stock = stock - 1 WHERE product_id = 3;

SAVEPOINT before_risky;                          -- a checkpoint inside the transaction
UPDATE products SET price = 0;                   -- oops, no WHERE
ROLLBACK TO SAVEPOINT before_risky;              -- undo only the mistake

COMMIT;                                          -- keep the stock change

SELECT name, price, stock FROM products WHERE product_id = 3;
```
```text
 name       |  price | stock
------------+--------+-------
 Headphones | 200.00 |    49
(1 row)
```

### The lost update problem

Two sessions both read `stock = 10`, both subtract 1 in application code, and both write `9`. One sale is lost. Three fixes:

```sql
-- 1. Best: do the maths in one statement
UPDATE products SET stock = stock - 1
WHERE product_id = 1 AND stock >= 1;             -- 0 rows updated = sold out

-- 2. Pessimistic: lock the row, decide, then write
BEGIN;
SELECT stock FROM products WHERE product_id = 1 FOR UPDATE;   -- others now wait
UPDATE products SET stock = stock - 1 WHERE product_id = 1;
COMMIT;

-- 3. Optimistic: write only if nobody changed the row since you read it
UPDATE products SET price = 1450, updated_at = now()
WHERE product_id = 1
  AND updated_at = '2020-01-01';                 -- the value you read earlier; 0 rows = retry
```

### Isolation levels in PostgreSQL

| Level | What you see | Use for |
|---|---|---|
| `READ COMMITTED` (default) | each statement sees the latest committed data | most work |
| `REPEATABLE READ` | one snapshot for the whole transaction | consistent reports |
| `SERIALIZABLE` | as if transactions ran one at a time | complex rules across rows |

The last two can fail with error `40001`. That's expected, and your app should retry the whole transaction.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT COUNT(*) FROM orders;
COMMIT;
```

### Deadlocks

Session A locks row 1 and wants row 2. Session B locks row 2 and wants row 1. PostgreSQL cancels one of them. **Prevention: always lock rows in the same order**, for example by id, and keep transactions short.

## 14. Functions

A function takes inputs, returns a value and can be used inside a query.

**Want more practice?** [04_functions_procedures_triggers.sql](04_functions_procedures_triggers.sql) has 30 more examples you can run: 11 functions, 8 procedures and 11 triggers.

### SQL functions: one query with a name

```sql
CREATE OR REPLACE FUNCTION customer_total(p_customer_id int)
RETURNS numeric
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(SUM(oi.quantity * oi.unit_price), 0)
    FROM orders o
    JOIN order_items oi USING (order_id)
    WHERE o.customer_id = p_customer_id
      AND o.status <> 'cancelled';
$$;

SELECT name, customer_total(customer_id) AS total
FROM customers
ORDER BY total DESC, name;
```
```text
 name       |   total
------------+---------
 Chi Nguyen | 2700.00
 Ana Lopez  | 2040.00
 Ben Carter |  470.00
 Elif Kaya  |  160.00
 Dara Kim   |       0
 Femi Ade   |       0
(6 rows)
```

`$$ ... $$` is just a way to quote text that contains single quotes.

### PL/pgSQL functions: variables, IF and errors

```sql
CREATE OR REPLACE FUNCTION discount_for(p_total numeric, p_vip boolean DEFAULT false)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_rate numeric := 0;
BEGIN
    IF p_total < 0 THEN
        RAISE EXCEPTION 'Total cannot be negative: %', p_total;
    ELSIF p_total >= 1000 THEN
        v_rate := 0.10;
    ELSIF p_total >= 200 THEN
        v_rate := 0.05;
    END IF;

    IF p_vip THEN
        v_rate := v_rate + 0.05;
    END IF;

    RETURN ROUND(p_total * v_rate, 2);
END;
$$;

SELECT discount_for(1500) AS normal,
       discount_for(1500, p_vip => true) AS vip,     -- named argument
       discount_for(50) AS small;
```
```text
 normal |    vip | small
--------+--------+-------
 150.00 | 225.00 |  0.00
(1 row)
```

```sql
SELECT discount_for(-5);  -- fails
```
```text
ERROR:  Total cannot be negative: -5
```

### Functions that return a table

```sql
CREATE OR REPLACE FUNCTION top_products(p_limit int DEFAULT 3)
RETURNS TABLE (product text, units bigint, revenue numeric)
LANGUAGE sql
STABLE
AS $$
    SELECT p.name, SUM(oi.quantity), SUM(oi.quantity * oi.unit_price)
    FROM order_items oi
    JOIN products p USING (product_id)
    JOIN orders o   USING (order_id)
    WHERE o.status <> 'cancelled'
    GROUP BY p.product_id
    ORDER BY 3 DESC
    LIMIT p_limit;
$$;

SELECT * FROM top_products(2);
```
```text
 product    | units | revenue
------------+-------+---------
 Laptop Pro |     2 | 3000.00
 Laptop Air |     1 | 1000.00
(2 rows)
```

### Tell the planner how the function behaves

| Label | Promise | Example |
|---|---|---|
| `IMMUTABLE` | same input always gives the same output, no table reads | maths, formatting |
| `STABLE` | reads tables, and is consistent within one statement | lookups |
| `VOLATILE` (default) | can change data or differ on every call | `random()`, writes |

A wrong label can give wrong results. Don't mark a function `IMMUTABLE` if it reads a table.

### Handling errors

```sql
CREATE OR REPLACE FUNCTION safe_int(p_text text)
RETURNS int
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    RETURN p_text::int;
EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RETURN NULL;
END;
$$;

SELECT safe_int('42') AS good, safe_int('forty-two') AS bad;
```
```text
 good |  bad
------+------
   42 | NULL
(1 row)
```

### Dynamic SQL without injection

When a table name is only known at run time, use `format` with `%I` for names, and `USING` for values. **Never glue in raw text.**

```sql
CREATE OR REPLACE FUNCTION count_where(p_table text, p_column text, p_value text)
RETURNS bigint
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_count bigint;
BEGIN
    EXECUTE format('SELECT COUNT(*) FROM %I WHERE %I::text = $1', p_table, p_column)
    INTO v_count
    USING p_value;
    RETURN v_count;
END;
$$;

SELECT count_where('orders', 'status', 'paid') AS paid_orders;
```
```text
 paid_orders
-------------
           3
(1 row)
```

## 15. Procedures

More examples: part 2 of [04_functions_procedures_triggers.sql](04_functions_procedures_triggers.sql), including money transfers, cursors and payroll.

| | Function | Procedure |
|---|---|---|
| Run with | `SELECT f()` | `CALL p()` |
| Returns | a value or table | nothing, or `INOUT` parameters |
| Can `COMMIT` inside | no | yes |
| Best for | calculations and lookups | multi-step jobs and batches |

This one places an order. It checks stock, reserves it and saves the items, and if any step fails, nothing is saved.

```sql
CREATE OR REPLACE PROCEDURE place_order(
    p_customer_id int,
    p_items       jsonb,                       -- [{"product_id":3,"quantity":2}]
    INOUT p_order_id int DEFAULT NULL          -- hands back the new id
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_item  record;
    v_price numeric;
BEGIN
    IF jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'An order needs at least one item';
    END IF;

    INSERT INTO orders (customer_id) VALUES (p_customer_id)
    RETURNING order_id INTO p_order_id;

    FOR v_item IN
        SELECT product_id, quantity
        FROM jsonb_to_recordset(p_items) AS x(product_id int, quantity int)
        ORDER BY product_id                    -- same lock order every time: fewer deadlocks
    LOOP
        UPDATE products
        SET stock = stock - v_item.quantity
        WHERE product_id = v_item.product_id
          AND stock >= v_item.quantity
        RETURNING price INTO v_price;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product % does not exist or has too little stock', v_item.product_id;
        END IF;

        INSERT INTO order_items (order_id, product_id, quantity, unit_price)
        VALUES (p_order_id, v_item.product_id, v_item.quantity, v_price);
    END LOOP;
END;
$$;

CALL place_order(6, '[{"product_id": 4, "quantity": 2}, {"product_id": 8, "quantity": 1}]');
```
```text
 p_order_id
------------
         10
(1 row)
```

```sql
CALL place_order(6, '[{"product_id": 8, "quantity": 1}, {"product_id": 7, "quantity": 1}]');  -- fails
```
```text
ERROR:  Product 7 does not exist or has too little stock
```

The cable was in stock and the lamp wasn't, so the whole order was undone, cable included:

```sql
SELECT o.order_id, o.customer_id, COUNT(*) AS items
FROM orders o JOIN order_items USING (order_id)
WHERE o.customer_id = 6
GROUP BY o.order_id;
```
```text
 order_id | customer_id | items
----------+-------------+-------
       10 |           6 |     2
(1 row)
```

Failed attempts still use up an id, so gaps in id numbers are normal.

## 16. Triggers

More examples: part 3 of [04_functions_procedures_triggers.sql](04_functions_procedures_triggers.sql), including soft delete, views and checks at `COMMIT`.

A trigger runs a function automatically when a table changes. In PostgreSQL you need two parts: a **trigger function**, then a **trigger** that attaches it.

| Choice | Options |
|---|---|
| When | `BEFORE` (can change or reject the row), `AFTER` (react to it), `INSTEAD OF` (views only) |
| Event | `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` |
| How often | `FOR EACH ROW` or `FOR EACH STATEMENT` |
| Data | `NEW` (row after), `OLD` (row before), `TG_OP` (which event), `TG_TABLE_NAME` |

### Trigger 1: keep `updated_at` correct (BEFORE)

```sql
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;                  -- BEFORE triggers must return the row to save
END;
$$;

CREATE TRIGGER products_updated_at
BEFORE UPDATE ON products
FOR EACH ROW
WHEN (OLD.* IS DISTINCT FROM NEW.*)      -- skip updates that change nothing
EXECUTE FUNCTION set_updated_at();
```

**Trap:** `RETURN NULL` in a `BEFORE` row trigger silently cancels the change.

### Trigger 2: audit log (AFTER)

```sql
CREATE TABLE audit_log (
    audit_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_name text NOT NULL,
    action     text NOT NULL,
    old_row    jsonb,
    new_row    jsonb,
    changed_by text NOT NULL DEFAULT current_user,
    changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION write_audit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO audit_log (table_name, action, old_row, new_row)
    VALUES (TG_TABLE_NAME, TG_OP,
            CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
            CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    RETURN NULL;                 -- ignored for AFTER triggers
END;
$$;

CREATE TRIGGER employees_audit
AFTER INSERT OR UPDATE OR DELETE ON employees
FOR EACH ROW EXECUTE FUNCTION write_audit();

UPDATE employees SET salary = 4300 WHERE name = 'Liam';

SELECT action, old_row ->> 'salary' AS old_salary, new_row ->> 'salary' AS new_salary
FROM audit_log;
```
```text
 action | old_salary | new_salary
--------+------------+------------
 UPDATE |    4000.00 |    4300.00
(1 row)
```

The same function works on any table. Just attach another trigger.

### Trigger 3: enforce a rule across rows (BEFORE)

```sql
CREATE OR REPLACE FUNCTION check_salary_below_manager()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_manager_salary numeric;
BEGIN
    SELECT salary INTO v_manager_salary
    FROM employees WHERE employee_id = NEW.manager_id;

    IF NEW.salary > v_manager_salary THEN
        RAISE EXCEPTION '% cannot earn more than their manager (%)', NEW.name, v_manager_salary;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER employees_salary_check
BEFORE INSERT OR UPDATE OF salary, manager_id ON employees
FOR EACH ROW EXECUTE FUNCTION check_salary_below_manager();

UPDATE employees SET salary = 8000 WHERE name = 'Jun';  -- fails
```
```text
ERROR:  Jun cannot earn more than their manager (7000.00)
```

If a plain `CHECK`, `UNIQUE` or foreign key can express the rule, use that instead. A trigger like this one also has gaps: it doesn't notice a manager's own salary going *down*, or two sessions changing related rows at once.

### Trigger 4: once per statement (fast for bulk changes)

A row trigger on a 100,000-row update runs 100,000 times. A statement trigger runs once and sees all the changed rows as a table:

```sql
CREATE OR REPLACE FUNCTION report_new_events()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_count bigint;
BEGIN
    SELECT COUNT(*) INTO v_count FROM new_rows;
    RAISE NOTICE '% events added by one statement', v_count;
    RETURN NULL;
END;
$$;

CREATE TRIGGER events_inserted
AFTER INSERT ON events
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION report_new_events();

INSERT INTO events (customer_id, event_type, created_at)
SELECT n, 'view', '2026-05-20 12:00+00' FROM generate_series(1, 500) AS n;
```
```text
NOTICE:  500 events added by one statement
```

```sql
DROP TRIGGER events_inserted ON events;          -- remove it again
```

**Use triggers sparingly.** They're invisible to someone reading the app code, they slow down writes, and they can set each other off. They suit audit logs and timestamps, but not business workflows or sending emails.

## 17. Batch processing

Databases work best on sets of rows. One statement for 10,000 rows is far faster than 10,000 statements.

### Loading many rows

From slowest to fastest: single `INSERT`s, then multi-row `INSERT`, then `INSERT ... SELECT` (data already in the database), then `COPY` (files).

```sql
-- In psql: \copy reads a file on YOUR machine
\copy customers (name, email, city) FROM 'customers.csv' WITH (FORMAT csv, HEADER)
```

For messy files, load into a **staging table** first, then clean and insert in one step:

```sql
CREATE TEMP TABLE staging (name text, email text, city text);

INSERT INTO staging VALUES                         -- pretend this came from COPY
    ('Ivy Chen', ' IVY@example.com ', 'Taipei'),
    ('Ivy Chen', 'ivy@example.com',   'Taipei'),   -- duplicate
    ('No Email', NULL,                'Oslo');     -- invalid

INSERT INTO customers (name, email, city)
SELECT DISTINCT ON (lower(trim(email))) name, lower(trim(email)), city
FROM staging
WHERE email IS NOT NULL
ORDER BY lower(trim(email))
ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city
RETURNING customer_id, name, email;
```
```text
 customer_id | name     | email
-------------+----------+-----------------
          10 | Ivy Chen | ivy@example.com
(1 row)
```

### Changing many rows in chunks

One giant `DELETE` holds locks for a long time and loses all its work if it fails. A procedure can commit after each chunk:

```sql
CREATE OR REPLACE PROCEDURE purge_events(p_before timestamptz, p_batch_size int DEFAULT 10000)
LANGUAGE plpgsql
AS $$
DECLARE
    v_deleted int;
    v_total   int := 0;
BEGIN
    LOOP
        DELETE FROM events
        WHERE event_id IN (
            SELECT event_id FROM events
            WHERE created_at < p_before
            ORDER BY event_id
            LIMIT p_batch_size
        );
        GET DIAGNOSTICS v_deleted = ROW_COUNT;     -- how many rows did that touch?
        EXIT WHEN v_deleted = 0;

        v_total := v_total + v_deleted;
        COMMIT;                                    -- release locks, keep progress
        RAISE NOTICE 'deleted % so far', v_total;
    END LOOP;
END;
$$;

CALL purge_events('2026-01-20 00:00+00');
```
```text
NOTICE:  deleted 10000 so far
NOTICE:  deleted 20000 so far
NOTICE:  deleted 27359 so far
```

A procedure that commits can't be called inside your own `BEGIN ... COMMIT` block.

### Move rows in one statement

```sql
CREATE TABLE orders_archive (LIKE orders);

WITH moved AS (
    DELETE FROM orders WHERE status = 'cancelled' RETURNING *
)
INSERT INTO orders_archive SELECT * FROM moved
RETURNING order_id, status;
```
```text
 order_id | status
----------+-----------
        5 | cancelled
(1 row)
```

Careful: `order_items` uses `ON DELETE CASCADE`, so those items were deleted. In real life, archive them first.

### A job queue with several workers

`SKIP LOCKED` lets each worker take different jobs without waiting:

```sql
CREATE TABLE jobs (
    job_id  int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payload text NOT NULL,
    status  text NOT NULL DEFAULT 'queued'
);
INSERT INTO jobs (payload) VALUES ('email 1'), ('email 2'), ('email 3');

UPDATE jobs SET status = 'running'
WHERE job_id IN (
    SELECT job_id FROM jobs
    WHERE status = 'queued'
    ORDER BY job_id
    LIMIT 2
    FOR UPDATE SKIP LOCKED
)
RETURNING job_id, payload;
```
```text
 job_id | payload
--------+---------
      1 | email 1
      2 | email 2
(2 rows)
```

**Running batches on a schedule:** use the `pg_cron` extension, or ordinary `cron` with `psql -c "CALL sql_tutorial.purge_events(...)"`. In that case, write schema names out in full inside the procedure too, because `cron` won't have your `search_path`.

## 18. Indexes and EXPLAIN

An index is like the index of a book: a sorted list that points to the rows. It makes reads faster, but it takes disk space and slows down writes.

`EXPLAIN` shows the plan. `EXPLAIN ANALYZE` also **runs** the query and shows real times, so wrap it in `BEGIN ... ROLLBACK` for an `UPDATE` or `DELETE`.

```sql
SET max_parallel_workers_per_gather = 0;            -- simpler plans for learning
ANALYZE events;                                     -- refresh the planner's statistics

EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT * FROM events WHERE customer_id = 42;
```
```text
Seq Scan on events (actual rows=35 loops=1)
  Filter: (customer_id = 42)
  Rows Removed by Filter: 173106
Planning Time: 0.319 ms
Execution Time: 25.968 ms
```

`Seq Scan` read the whole table and threw almost all of it away. Add an index:

```sql
CREATE INDEX events_customer_created_idx ON events (customer_id, created_at);

EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF)
SELECT * FROM events WHERE customer_id = 42;
```
```text
Bitmap Heap Scan on events (actual rows=35 loops=1)
  Recheck Cond: (customer_id = 42)
  Heap Blocks: exact=35
  ->  Bitmap Index Scan on events_customer_created_idx (actual rows=35 loops=1)
        Index Cond: (customer_id = 42)
Planning Time: 0.384 ms
Execution Time: 0.187 ms
```

Compare the two `Execution Time` lines. Your numbers will differ, but the gap should be large.

| In the plan | Meaning |
|---|---|
| `Seq Scan` | reads the whole table. Fine for small tables or when you need most rows |
| `Index Scan` | uses the index, then fetches rows |
| `Index Only Scan` | answers from the index alone (best) |
| `Bitmap Heap Scan` | collects many matches from the index, then reads the table in order |
| `Nested Loop` / `Hash Join` / `Merge Join` | few rows / big unsorted inputs / big sorted inputs |
| estimated `rows` far from actual | old statistics, so run `ANALYZE` |

### Kinds of index

```sql
-- Several columns: equality columns first, then the range or sort column
CREATE INDEX events_type_created_idx ON events (event_type, created_at);

-- Partial: only the rows you search for
CREATE INDEX orders_pending_idx ON orders (ordered_at) WHERE status = 'pending';

-- Expression: matches WHERE lower(email) = ...
CREATE UNIQUE INDEX customers_email_lower_idx ON customers (lower(email));

-- Covering: carries extra columns, which allows index-only scans
CREATE INDEX orders_customer_idx ON orders (customer_id) INCLUDE (status, ordered_at);

-- GIN: for jsonb, arrays and full-text search
CREATE INDEX products_attributes_idx ON products USING gin (attributes);
```

On a live system, `CREATE INDEX CONCURRENTLY` avoids blocking writes. It can't run inside a transaction.

### Why isn't my index used?

| Problem | Fix |
|---|---|
| `WHERE lower(email) = 'x'` with an index on `email` | index the expression |
| `WHERE created_at::date = '2026-03-01'` | `created_at >= '2026-03-01' AND created_at < '2026-03-02'` |
| `LIKE '%phone'` | a trigram index (`pg_trgm`) or full-text search |
| index on `(a, b)`, but filtering only on `b` | an index that starts with `b` |
| the table is tiny, or most rows match | nothing, a full scan really is faster |

PostgreSQL doesn't index foreign keys for you, so add those yourself.

### Paging: avoid big OFFSETs

`OFFSET 100000` reads and discards 100,000 rows. Remember the last row you saw instead (**keyset pagination**):

```sql
SELECT event_id, event_type, created_at
FROM events
WHERE customer_id = 42
  AND (created_at, event_id) < ('2026-05-01 00:00+00', 999999999)   -- last row of previous page
ORDER BY created_at DESC, event_id DESC
LIMIT 3;
```
```text
 event_id | event_type | created_at
----------+------------+------------------------
   170041 | purchase   | 2026-04-29 02:01:00+00
   165041 | click      | 2026-04-25 14:41:00+00
   160041 | purchase   | 2026-04-22 03:21:00+00
(3 rows)
```

### Full-text search

```sql
SELECT name
FROM products
WHERE to_tsvector('english', name) @@ websearch_to_tsquery('english', 'laptops -pro');
```
```text
 name
------------
 Laptop Air
(1 row)
```

It matched "laptops" to "Laptop" and left out "Pro". For big tables, add a GIN index on that same `to_tsvector(...)` expression.

## 19. Caching

Caching means keeping an answer so you don't have to work it out again. There are several layers:

| Layer | What it keeps | Who manages it |
|---|---|---|
| Buffer cache | table and index pages in memory | the database |
| Plan cache | the plan of a prepared statement | the database |
| Materialized view | the result of a whole query | you refresh it |
| Summary table | running totals, kept current by a trigger | you |
| Key-value cache table | any computed value, with an expiry | you |
| Redis or app memory | results outside the database | your app |

**Before caching anything, try an index.** A cache can be out of date, but an index can't.

### Buffer cache

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF)
SELECT COUNT(*) FROM events WHERE event_type = 'cart';
```
```text
Aggregate (actual rows=1 loops=1)
  Buffers: shared hit=2 read=168
  ->  Index Only Scan using events_type_created_idx on events (actual rows=43162 loops=1)
        Index Cond: (event_type = 'cart'::text)
        Heap Fetches: 28
        Buffers: shared hit=2 read=168
Planning Time: 0.141 ms
Execution Time: 14.456 ms
```

`shared hit` means pages found in memory, and `read` means pages fetched from outside PostgreSQL's cache. The size is set by `shared_buffers`, often about 25% of RAM on a dedicated server. PostgreSQL has no cache of query *results*, and MySQL removed its query cache in version 8.0.

### Plan cache: prepared statements

```sql
PREPARE orders_by_status (text) AS
    SELECT COUNT(*) FROM orders WHERE status = $1;

EXECUTE orders_by_status('paid');
```
```text
 count
-------
     3
(1 row)
```

Prepared statements last for one session. Most database drivers can create them for you, and passing values as parameters also blocks SQL injection.

### Materialized view: cache a whole query

```sql
CREATE MATERIALIZED VIEW daily_events AS
SELECT created_at::date AS day, event_type, COUNT(*) AS total
FROM events
GROUP BY 1, 2;

CREATE UNIQUE INDEX daily_events_key ON daily_events (day, event_type);

INSERT INTO events (customer_id, event_type, created_at)
VALUES (1, 'click', '2026-05-20 12:00+00');

SELECT 'cached' AS source, COALESCE(SUM(total), 0) AS clicks
FROM daily_events WHERE day = '2026-05-20' AND event_type = 'click'
UNION ALL
SELECT 'live', COUNT(*)
FROM events WHERE created_at::date = '2026-05-20' AND event_type = 'click';
```
```text
 source | clicks
--------+--------
 cached |      0
 live   |      1
(2 rows)
```

The cache is out of date until you refresh it:

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_events;   -- readers aren't blocked

SELECT total FROM daily_events WHERE day = '2026-05-20' AND event_type = 'click';
```
```text
 total
-------
     1
(1 row)
```

`CONCURRENTLY` needs that unique index. This approach suits reports that can be a few minutes or hours old.

### Summary table: a cache that is always right

A trigger updates the total in the same transaction as the change:

```sql
CREATE TABLE product_sales_cache (
    product_id int PRIMARY KEY REFERENCES products ON DELETE CASCADE,
    units_sold bigint NOT NULL DEFAULT 0
);

INSERT INTO product_sales_cache                        -- fill it once
SELECT product_id, SUM(quantity) FROM order_items GROUP BY product_id;

CREATE OR REPLACE FUNCTION update_sales_cache()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN              -- take away the old amount
        UPDATE product_sales_cache
        SET units_sold = units_sold - OLD.quantity
        WHERE product_id = OLD.product_id;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN              -- add the new amount
        INSERT INTO product_sales_cache AS c (product_id, units_sold)
        VALUES (NEW.product_id, NEW.quantity)
        ON CONFLICT (product_id)
        DO UPDATE SET units_sold = c.units_sold + EXCLUDED.units_sold;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER order_items_sales_cache
AFTER INSERT OR UPDATE OR DELETE ON order_items
FOR EACH ROW EXECUTE FUNCTION update_sales_cache();

UPDATE order_items SET quantity = 5 WHERE order_id = 6 AND product_id = 8;   -- was 3

SELECT c.units_sold AS cached,
       (SELECT SUM(quantity) FROM order_items WHERE product_id = 8) AS live
FROM product_sales_cache c
WHERE product_id = 8;
```
```text
 cached | live
--------+------
      8 |    8
(1 row)
```

The cost: every sale of the same product now waits for the same summary row.

### Key-value cache with an expiry time

An `UNLOGGED` table is faster to write, but it's emptied after a crash. That's fine for a cache.

```sql
CREATE UNLOGGED TABLE kv_cache (
    key        text PRIMARY KEY,
    value      jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE OR REPLACE FUNCTION cached_top_products(p_limit int)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    v_key   text := 'top_products:' || p_limit;
    v_value jsonb;
BEGIN
    SELECT value INTO v_value FROM kv_cache
    WHERE key = v_key AND expires_at > now();
    IF FOUND THEN
        RAISE NOTICE 'cache hit';
        RETURN v_value;
    END IF;

    RAISE NOTICE 'cache miss';
    SELECT jsonb_agg(t) INTO v_value FROM top_products(p_limit) AS t;

    INSERT INTO kv_cache VALUES (v_key, v_value, now() + interval '5 minutes')
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at;
    RETURN v_value;
END;
$$;

SELECT cached_top_products(1);
```
```text
NOTICE:  cache miss
 cached_top_products
-------------------------------------------------------------
 [{"units": 2, "product": "Laptop Pro", "revenue": 3000.00}]
(1 row)
```

```sql
SELECT cached_top_products(1);      -- the second call is served from the cache
```
```text
NOTICE:  cache hit
 cached_top_products
-------------------------------------------------------------
 [{"units": 2, "product": "Laptop Pro", "revenue": 3000.00}]
(1 row)
```

```sql
DELETE FROM kv_cache WHERE expires_at <= now();     -- run this on a schedule
```

### Redis: the cache-aside pattern

```text
read:   value = redis.get(key)
        if missing: value = run the SQL; redis.set(key, value, expire = 300 seconds)
write:  update the database, COMMIT, then delete the key from redis
```

**Three classic cache problems:**

- **Stale data:** always set an expiry time, even if you also delete keys on write.
- **Stampede:** a popular key expires and 1,000 requests all recompute it. Let one do the work with a lock, such as `pg_try_advisory_xact_lock(hashtext(key))`.
- **Missing invalidation:** the database can tell your app when something changes. Run `LISTEN cache_invalidate;` in the app, and `NOTIFY` when data changes:

```sql
SELECT pg_notify('cache_invalidate', 'product:3');
```

## 20. Partitions and security

### Partitioning: split one huge table into pieces

```sql
CREATE TABLE measurements (
    taken_at timestamptz NOT NULL,
    value    numeric NOT NULL
) PARTITION BY RANGE (taken_at);

CREATE TABLE measurements_2026_01 PARTITION OF measurements
    FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');       -- end is not included
CREATE TABLE measurements_2026_02 PARTITION OF measurements
    FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE measurements_other PARTITION OF measurements DEFAULT;

EXPLAIN (COSTS OFF)
SELECT * FROM measurements
WHERE taken_at >= '2026-02-10' AND taken_at < '2026-02-11';
```
```text
Seq Scan on measurements_2026_02 measurements
  Filter: ((taken_at >= '2026-02-10 00:00:00+00'::timestamp with time zone) AND (taken_at < '2026-02-11 00:00:00+00'::timestamp with time zone))
```

Only the February piece is read. Removing an old month is instant too: `DROP TABLE measurements_2026_01`. This is worth it for very large tables (tens of millions of rows or more), and usually not before.

### Roles and permissions

Give each app only what it needs. Creating roles requires an admin user such as `postgres`:

```sql
BEGIN;
CREATE ROLE report_reader;
GRANT USAGE ON SCHEMA sql_tutorial TO report_reader;
GRANT SELECT ON products, orders TO report_reader;

SET LOCAL ROLE report_reader;                        -- act as that role
DELETE FROM products;  -- fails
```
```text
ERROR:  permission denied for table products
```

```sql
ROLLBACK;                                            -- also removes the demo role
```

### Row-level security: users see only their own rows

```sql
BEGIN;
CREATE ROLE shop_app;
GRANT USAGE ON SCHEMA sql_tutorial TO shop_app;
GRANT SELECT ON orders TO shop_app;

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_orders ON orders FOR SELECT
    USING (customer_id = current_setting('app.customer_id')::int);

SET LOCAL ROLE shop_app;
SET LOCAL app.customer_id = '2';                     -- the app sets this per request
SELECT order_id, customer_id FROM orders ORDER BY order_id;   -- no WHERE needed
```
```text
 order_id | customer_id
----------+-------------
        2 |           2
        6 |           2
(2 rows)
```

```sql
ROLLBACK;
```

Superusers and the table's owner skip these policies by default, so your app should connect as neither.

### SQL injection

```text
BAD:   "SELECT * FROM users WHERE name = '" + input + "'"     input: ' OR '1'='1
GOOD:  execute("SELECT * FROM users WHERE name = $1", [input])
```

Always send values as parameters. Never build SQL by joining strings with user input.

---

# Part 4: Reference and practice

## 21. MySQL and SQL Server differences

**Not tested:** the MySQL and SQL Server examples in this chapter, and `\copy` in chapter 17, are the only SQL in this guide that hasn't been run.

| Task | PostgreSQL | MySQL 8 | SQL Server |
|---|---|---|---|
| First 10 rows | `LIMIT 10` | `LIMIT 10` | `SELECT TOP 10 ...` |
| Automatic id | `GENERATED ... AS IDENTITY` | `AUTO_INCREMENT` | `IDENTITY(1,1)` |
| Join text | `a \|\| b` | `CONCAT(a, b)` | `a + b` or `CONCAT(a, b)` |
| Now | `now()` | `NOW()` | `SYSDATETIME()` |
| Add a day | `d + interval '1 day'` | `DATE_ADD(d, INTERVAL 1 DAY)` | `DATEADD(day, 1, d)` |
| Upsert | `ON CONFLICT ... DO UPDATE` | `ON DUPLICATE KEY UPDATE` | `MERGE` |
| Return changed rows | `RETURNING` | not available | `OUTPUT` |
| Quote a name | `"name"` | `` `name` `` | `[name]` |
| Materialized view | yes | no (use a table and an event) | indexed view |
| Run a procedure | `CALL p()` | `CALL p()` | `EXEC p` |
| Scheduled job | `pg_cron` | `CREATE EVENT` | SQL Server Agent |
| Show the plan | `EXPLAIN ANALYZE` | `EXPLAIN ANALYZE` | actual execution plan |

### MySQL: trigger and procedure

```sql
DELIMITER //                                   -- so ; inside the body doesn't end it

CREATE TRIGGER products_price_check
BEFORE UPDATE ON products
FOR EACH ROW
BEGIN
    IF NEW.price < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Price cannot be negative';
    END IF;
END //

CREATE PROCEDURE raise_prices(IN p_category INT, IN p_percent DECIMAL(5,2), OUT p_changed INT)
BEGIN
    UPDATE products SET price = price * (1 + p_percent / 100) WHERE category_id = p_category;
    SET p_changed = ROW_COUNT();
END //

DELIMITER ;

CALL raise_prices(3, 5, @changed);
SELECT @changed;
```

MySQL puts the code directly in the trigger, and only has row-level triggers.

### SQL Server: trigger and procedure

```sql
CREATE TRIGGER trg_products_audit ON products
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO price_audit (product_id, old_price, new_price)
    SELECT d.product_id, d.price, i.price
    FROM deleted d                              -- rows before
    JOIN inserted i ON i.product_id = d.product_id   -- rows after
    WHERE d.price <> i.price;
END;
GO

CREATE PROCEDURE raise_prices @category INT, @percent DECIMAL(5,2)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;
        UPDATE products SET price = price * (1 + @percent / 100) WHERE category_id = @category;
        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;
    END CATCH;
END;
GO

EXEC raise_prices @category = 3, @percent = 5;
```

SQL Server triggers run once per **statement**, so `inserted` and `deleted` can hold many rows. `GO` separates **batches** in SQL Server tools, which is another meaning of the word "batch".

## 22. Exercises

Run `01_setup.sql` again first, so your data matches these answers. Try each one before opening the answer.

**1. (Basic)** List products under 100 that are in stock, cheapest first.

<details><summary>Answer</summary>

```sql
SELECT name, price FROM products
WHERE price < 100 AND stock > 0
ORDER BY price;
```
```text
 name      | price
-----------+-------
 USB Cable | 10.00
 Kettle    | 40.00
 Speaker   | 80.00
(3 rows)
```

</details>

**2. (Joins)** Which products have never been ordered?

<details><summary>Answer</summary>

```sql
SELECT p.name FROM products p
WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.product_id);
```
```text
 name
-----------
 Desk Lamp
(1 row)
```

</details>

**3. (Grouping)** Show each city with more than one customer. Ignore unknown cities.

<details><summary>Answer</summary>

```sql
SELECT city, COUNT(*) AS customers FROM customers
WHERE city IS NOT NULL
GROUP BY city
HAVING COUNT(*) > 1;
```
```text
 city   | customers
--------+-----------
 London |         2
(1 row)
```

</details>

**4. (Windows)** Find each customer's first order, and how many days after signing up it came.

<details><summary>Answer</summary>

```sql
SELECT c.name, f.order_id, f.ordered_at::date - c.created_at::date AS days_after_signup
FROM customers c
JOIN (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY ordered_at) AS rn
    FROM orders
) f ON f.customer_id = c.customer_id AND f.rn = 1
ORDER BY c.customer_id;
```
```text
 name       | order_id | days_after_signup
------------+----------+-------------------
 Ana Lopez  |        1 |                64
 Ben Carter |        2 |                59
 Chi Nguyen |        4 |                71
 Dara Kim   |        5 |                41
 Elif Kaya  |        9 |                69
(5 rows)
```

</details>

**5. (Recursion)** List every category under Electronics, at any depth.

<details><summary>Answer</summary>

```sql
WITH RECURSIVE tree AS (
    SELECT category_id, name FROM categories WHERE name = 'Electronics'
    UNION ALL
    SELECT c.category_id, c.name FROM categories c JOIN tree t ON c.parent_id = t.category_id
)
SELECT name FROM tree WHERE name <> 'Electronics' ORDER BY name;
```
```text
 name
-----------
 Audio
 Computers
 Laptops
(3 rows)
```

</details>

**6. (Trigger)** Stop anyone from changing an order once it has shipped.

<details><summary>Answer</summary>

```sql
CREATE FUNCTION protect_shipped() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Order % has shipped and cannot change', OLD.order_id;
END;
$$;

CREATE TRIGGER orders_protect_shipped
BEFORE UPDATE OR DELETE ON orders
FOR EACH ROW WHEN (OLD.status = 'shipped')
EXECUTE FUNCTION protect_shipped();

UPDATE orders SET status = 'cancelled' WHERE order_id = 1;  -- fails
```
```text
ERROR:  Order 1 has shipped and cannot change
```

</details>

**7. (Procedure)** Write `cancel_order(id)`. It cancels a pending or paid order and puts its stock back. Calling it twice must not add the stock twice.

<details><summary>Answer</summary>

```sql
CREATE PROCEDURE cancel_order(p_order_id int) LANGUAGE plpgsql AS $$
BEGIN
    UPDATE orders SET status = 'cancelled'
    WHERE order_id = p_order_id AND status IN ('pending', 'paid');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order % cannot be cancelled', p_order_id;
    END IF;

    UPDATE products p SET stock = p.stock + oi.quantity
    FROM order_items oi
    WHERE oi.order_id = p_order_id AND oi.product_id = p.product_id;
END;
$$;

CALL cancel_order(8);
SELECT name, stock FROM products WHERE product_id = 3;   -- was 50, order 8 had 2
```
```text
 name       | stock
------------+-------
 Headphones |    52
(1 row)
```

```sql
CALL cancel_order(8);  -- fails
```
```text
ERROR:  Order 8 cannot be cancelled
```

</details>

**8. (Performance)** Make this fast: `SELECT * FROM events WHERE event_type = 'purchase' AND created_at >= '2026-03-01' ORDER BY created_at LIMIT 20`.

<details><summary>Answer</summary>

The equality column goes first, then the range and sort column:

```sql
CREATE INDEX events_type_time_idx ON events (event_type, created_at);

EXPLAIN (COSTS OFF)
SELECT * FROM events
WHERE event_type = 'purchase' AND created_at >= '2026-03-01'
ORDER BY created_at
LIMIT 20;
```
```text
Limit
  ->  Index Scan using events_type_time_idx on events
        Index Cond: ((event_type = 'purchase'::text) AND (created_at >= '2026-03-01 00:00:00+00'::timestamp with time zone))
```

There's no `Sort` step, because the index is already in order. The database reads 20 entries and stops.

</details>
