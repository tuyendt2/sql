# SQL Cheat Sheet

Short versions to memorise. Explanations are in [SQL_GUIDE.md](SQL_GUIDE.md). Syntax is PostgreSQL. The [last section](#mysql-and-sql-server) covers MySQL and SQL Server.

## Memory tricks

| Remember | It means |
|---|---|
| **"Funny Wizards Gather Honey, So Others Laugh"** | the order SQL runs in: **F**ROM, **W**HERE, **G**ROUP BY, **H**AVING, **S**ELECT, **O**RDER BY, **L**IMIT |
| **WHERE = rows, HAVING = groups** | `WHERE` filters before grouping, `HAVING` after |
| **"LEFT keeps left"** | `LEFT JOIN` keeps every left row, with `NULL` for missing matches |
| **"NULL = unknown"** | use `IS NULL`, never `= NULL` |
| **"GROUP BY squeezes, OVER keeps"** | grouping merges rows, windows don't |
| **"RANK skips, DENSE doesn't"** | 1,1,3 versus 1,1,2 |
| **"BEFORE fixes, AFTER records"** | change or reject in `BEFORE` triggers, log in `AFTER` triggers |
| **"NEW comes in, OLD goes out"** | `INSERT` has only `NEW`, `DELETE` only `OLD`, `UPDATE` both |
| **"Functions answer, procedures act"** | `SELECT f()` versus `CALL p()`. Only procedures can `COMMIT` |
| **"Equal first, range last"** | column order in an index |
| **"One arrow JSON, two arrows text"** | `->` versus `->>` |
| **ACID** | **A**tomic, **C**onsistent, **I**solated, **D**urable |

## Query skeleton

```sql
SELECT c.name, COUNT(*) AS orders
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status <> 'cancelled'
GROUP BY c.customer_id, c.name
HAVING COUNT(*) >= 2
ORDER BY orders DESC
LIMIT 10;
```

## Filters

| Want | Write |
|---|---|
| in a list | `x IN (1, 2)` |
| in a range (ends included) | `x BETWEEN 1 AND 9` |
| text pattern | `x LIKE 'A%'`, or `ILIKE` to ignore case |
| missing | `x IS NULL` |
| default for missing | `COALESCE(x, 0)` |
| avoid dividing by zero | `a / NULLIF(b, 0)` |
| compare, treating NULL as a value | `a IS DISTINCT FROM b` |
| a whole month | `d >= '2026-03-01' AND d < '2026-04-01'` |
| has a match | `EXISTS (SELECT 1 ...)` |
| has no match | `NOT EXISTS (...)`, not `NOT IN` |

## Joins and sets

| Join | Keeps | | Set | Result |
|---|---|---|---|---|
| `JOIN` | matches only | | `UNION ALL` | all rows (fast) |
| `LEFT JOIN` | all left rows | | `UNION` | all, no duplicates |
| `FULL JOIN` | all rows | | `INTERSECT` | in both |
| `CROSS JOIN` | every pair | | `EXCEPT` | in first only |

## Changing data

```sql
BEGIN;
INSERT INTO customers (name, email) VALUES ('A', 'a@x.com'), ('B', 'b@x.com');
UPDATE products SET price = price * 1.1 WHERE category_id = 3 RETURNING *;
DELETE FROM customers WHERE email = 'b@x.com';

INSERT INTO customers (name, email) VALUES ('A2', 'a@x.com')      -- upsert
ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name;
ROLLBACK;                                                         -- or COMMIT
```

## Tables

```sql
CREATE TABLE notes (
    note_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id int NOT NULL REFERENCES products ON DELETE CASCADE,
    body       text NOT NULL CHECK (body <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notes ADD COLUMN pinned boolean NOT NULL DEFAULT false;
DROP TABLE notes;
```

Types: money `numeric(10,2)`, time `timestamptz`, text `text`, flexible data `jsonb`.

## CTE and recursion

```sql
WITH RECURSIVE org AS (
    SELECT employee_id, name, 1 AS level FROM employees WHERE manager_id IS NULL   -- start
    UNION ALL
    SELECT e.employee_id, e.name, level + 1                                        -- repeat
    FROM employees e JOIN org ON e.manager_id = org.employee_id
)
SELECT * FROM org;
```

## Window functions

| Want | Write |
|---|---|
| number the rows | `ROW_NUMBER() OVER (PARTITION BY g ORDER BY x)` |
| rank with ties | `RANK()` or `DENSE_RANK()` |
| previous / next row | `LAG(x)` / `LEAD(x) OVER (ORDER BY d)` |
| running total | `SUM(x) OVER (ORDER BY d)` |
| share of total | `x / SUM(x) OVER ()` |
| 7-row average | `AVG(x) OVER (ORDER BY d ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)` |

```sql
SELECT * FROM (                                            -- top 1 per group
    SELECT *, ROW_NUMBER() OVER (PARTITION BY department ORDER BY salary DESC) AS rn
    FROM employees
) t WHERE rn = 1;
```

## Function

30 examples to run: [04_functions_procedures_triggers.sql](04_functions_procedures_triggers.sql).

```sql
CREATE OR REPLACE FUNCTION add_tax(p_amount numeric, p_rate numeric DEFAULT 0.2)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_result numeric;
BEGIN
    IF p_amount < 0 THEN RAISE EXCEPTION 'negative: %', p_amount; END IF;
    v_result := p_amount * (1 + p_rate);
    RETURN v_result;
END;
$$;

SELECT add_tax(100);
```

`IMMUTABLE` = pure maths. `STABLE` = reads tables. `VOLATILE` = writes or random (the default).

## Procedure

```sql
CREATE OR REPLACE PROCEDURE restock(p_product_id int, p_qty int)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE products SET stock = stock + p_qty WHERE product_id = p_product_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'no product %', p_product_id; END IF;
END;
$$;

CALL restock(7, 10);
```

## Trigger = function + attachment

```sql
CREATE OR REPLACE FUNCTION touch_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;                          -- NULL here would cancel the change
END;
$$;

CREATE OR REPLACE TRIGGER products_touch
BEFORE UPDATE ON products
FOR EACH ROW EXECUTE FUNCTION touch_row();
```

## PL/pgSQL building blocks

| Want | Write |
|---|---|
| query into a variable | `SELECT x INTO v FROM ...;` |
| was a row found? | `IF NOT FOUND THEN` |
| rows affected | `GET DIAGNOSTICS n = ROW_COUNT;` |
| loop over rows | `FOR r IN SELECT ... LOOP ... END LOOP;` |
| loop until done | `LOOP ... EXIT WHEN n = 0; END LOOP;` |
| print a message | `RAISE NOTICE 'x = %', x;` |
| stop with an error | `RAISE EXCEPTION '...';` |
| catch an error | `BEGIN ... EXCEPTION WHEN unique_violation THEN ... END;` |
| safe dynamic SQL | `EXECUTE format('... %I ... $1', tbl) USING val;` |

## Batch

| Want | Write |
|---|---|
| load a file | `\copy t FROM 'f.csv' WITH (FORMAT csv, HEADER)` |
| load from a query | `INSERT INTO t SELECT ...` |
| delete in chunks | loop: `DELETE ... WHERE id IN (SELECT id ... LIMIT 10000)`, then `COMMIT` |
| move rows | `WITH m AS (DELETE ... RETURNING *) INSERT INTO archive SELECT * FROM m` |
| job queue | `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1` |

## Transactions and locks

| Want | Write |
|---|---|
| all or nothing | `BEGIN; ... COMMIT;` or `ROLLBACK;` |
| partial undo | `SAVEPOINT s; ... ROLLBACK TO SAVEPOINT s;` |
| lock a row | `SELECT ... FOR UPDATE` |
| stable report | `BEGIN ISOLATION LEVEL REPEATABLE READ` |
| avoid deadlocks | always lock rows in the same order |

## Indexes

```sql
CREATE INDEX ON orders (customer_id, ordered_at);              -- equal first, range last
CREATE INDEX ON orders (ordered_at) WHERE status = 'pending';  -- partial
CREATE INDEX ON customers (lower(email));                      -- expression
CREATE INDEX ON products USING gin (attributes);               -- jsonb
EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 1;    -- check the plan
```

Slow query? **1.** `EXPLAIN ANALYZE`. **2.** Look for a `Seq Scan` that discards many rows. **3.** Add an index. **4.** Run `ANALYZE`. **5.** Only then think about caching.

## Cache

| Need | Use |
|---|---|
| a report can be slightly old | materialized view + `REFRESH ... CONCURRENTLY` |
| a total must always be right | summary table + trigger |
| any value, with an expiry | `UNLOGGED` table with `expires_at`, or Redis |
| the same query many times | prepared statement (caches the plan, not the result) |
| check memory use | `EXPLAIN (ANALYZE, BUFFERS)`: `hit` = memory, `read` = fetched |

Cache-aside: **read** cache, on a miss run the SQL and store it with an expiry. **Write** to the database, commit, then delete the key.

## JSON

| Want | Write |
|---|---|
| get JSON / text | `j -> 'a'` / `j ->> 'a'` |
| nested text | `j #>> '{a,b}'` |
| contains | `j @> '{"a": 1}'` |
| change a key | `jsonb_set(j, '{a}', '2')` |
| array to rows | `jsonb_array_elements(j)` |
| rows to array | `jsonb_agg(x)` |

## Text and dates

`lower(s)` `trim(s)` `length(s)` `a || b` `split_part(s, ',', 1)` `replace(s, 'a', 'b')` `string_agg(s, ', ')`

`now()` `date_trunc('month', d)` `d + interval '1 day'` `extract(year FROM d)` `to_char(d, 'YYYY-MM-DD')`

## MySQL and SQL Server

| PostgreSQL | MySQL 8 | SQL Server |
|---|---|---|
| `LIMIT 10` | `LIMIT 10` | `TOP 10` |
| `IDENTITY` | `AUTO_INCREMENT` | `IDENTITY(1,1)` |
| `ON CONFLICT` | `ON DUPLICATE KEY UPDATE` | `MERGE` |
| `RETURNING` | none | `OUTPUT` |
| `RAISE EXCEPTION` | `SIGNAL SQLSTATE '45000'` | `THROW` |
| `NEW` / `OLD` | `NEW` / `OLD` | `inserted` / `deleted` |
| `CALL p()` | `CALL p()` | `EXEC p` |
| `$$ ... $$` | `DELIMITER //` | `GO` between batches |

## Flash cards

Answer aloud before opening each one. Repeat the ones you miss tomorrow, then after 3 days, then after 7.

<details><summary>1. Why can't WHERE use a SELECT alias?</summary>WHERE runs before SELECT, so the alias doesn't exist yet.</details>
<details><summary>2. How do you find customers with no orders?</summary>LEFT JOIN orders and keep rows WHERE order_id IS NULL, or use NOT EXISTS.</details>
<details><summary>3. Why is NOT IN dangerous?</summary>One NULL in the list makes it return no rows.</details>
<details><summary>4. COUNT(*) or COUNT(col): what's the difference?</summary>COUNT(*) counts rows. COUNT(col) skips NULLs.</details>
<details><summary>5. How do you get the top row per group?</summary>ROW_NUMBER() OVER (PARTITION BY ... ORDER BY ...) in a subquery, then keep rn = 1.</details>
<details><summary>6. What does a BEFORE trigger return?</summary>NEW to save the row (OLD for a delete). NULL cancels the change.</details>
<details><summary>7. When do you need a procedure instead of a function?</summary>When you need to COMMIT inside, for example after each batch.</details>
<details><summary>8. Which column goes first in an index for a = 1 AND b > 5?</summary>a. Equal first, range last.</details>
<details><summary>9. View or materialized view?</summary>A view is a saved query and always current. A materialized view stores the result and needs a refresh.</details>
<details><summary>10. How do you stop two buyers taking the last item?</summary>UPDATE ... SET stock = stock - 1 WHERE stock >= 1, then check that one row changed.</details>
<details><summary>11. How do several workers share one job table?</summary>FOR UPDATE SKIP LOCKED.</details>
<details><summary>12. How do you prevent SQL injection?</summary>Send values as parameters. Never join user input into SQL text.</details>
