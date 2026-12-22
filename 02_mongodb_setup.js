// Practice data for NOSQL_GUIDE.md (MongoDB 6+). It's the same shop as 01_setup.sql.
// Run it with:  mongosh 02_mongodb_setup.js
// Re-running this file DROPS and rebuilds the "nosql_tutorial" database, so it is also your reset button.

const shop = db.getSiblingDB("nosql_tutorial");
shop.dropDatabase();

const day = (text) => new Date(text + "T12:00:00Z");

shop.customers.insertMany([
  { _id: 1, name: "Ana Lopez",  email: "ana@example.com",  address: { city: "Madrid", country: "ES" }, createdAt: day("2025-11-02") },
  { _id: 2, name: "Ben Carter", email: "ben@example.com",  address: { city: "London", country: "GB" }, createdAt: day("2025-11-20") },
  { _id: 3, name: "Chi Nguyen", email: "chi@example.com",  address: { city: "Hanoi",  country: "VN" }, createdAt: day("2025-12-05") },
  { _id: 4, name: "Dara Kim",   email: "dara@example.com", address: { city: "Seoul",  country: "KR" }, createdAt: day("2026-01-10") },
  { _id: 5, name: "Elif Kaya",  email: "elif@example.com", createdAt: day("2026-01-15") },              // no address field at all
  { _id: 6, name: "Femi Ade",   email: "femi@example.com", address: { city: "London", country: "GB" }, createdAt: day("2026-02-01") }, // never orders
]);

shop.categories.insertMany([
  { _id: "electronics", parent: null },
  { _id: "computers",   parent: "electronics" },
  { _id: "laptops",     parent: "computers" },
  { _id: "audio",       parent: "electronics" },
  { _id: "home",        parent: null },
  { _id: "kitchen",     parent: "home" },
]);

// Prices are whole units to keep the output readable. For cents, see "Choosing types" in the guide.
shop.products.insertMany([
  { _id: 1, name: "Laptop Pro",   category: "laptops",   price: 1500, stock: 10,  tags: ["work", "premium"], specs: { ramGb: 32 } },
  { _id: 2, name: "Laptop Air",   category: "laptops",   price: 1000, stock: 15,  tags: ["work", "light"],   specs: { ramGb: 16 } },
  { _id: 3, name: "Headphones",   category: "audio",     price: 200,  stock: 50,  tags: ["music"],           specs: { wireless: true } },
  { _id: 4, name: "Speaker",      category: "audio",     price: 80,   stock: 40,  tags: ["music", "party"],  specs: { wireless: true } },
  { _id: 5, name: "Coffee Maker", category: "kitchen",   price: 120,  stock: 20,  tags: [],                  specs: { watts: 900 } },
  { _id: 6, name: "Kettle",       category: "kitchen",   price: 40,   stock: 60,  tags: [],                  specs: { watts: 2200 } },
  { _id: 7, name: "Desk Lamp",    category: "home",      price: 35,   stock: 0 },
  { _id: 8, name: "USB Cable",    category: "computers", price: 10,   stock: 200, specs: { lengthM: 2 } },
]);

// Each order carries its own items: one read gets the whole order.
const item = (productId, name, qty, price) => ({ productId, name, qty, price });
shop.orders.insertMany([
  { _id: 1, customerId: 1, status: "shipped",   orderedAt: day("2026-01-05"), items: [item(1, "Laptop Pro", 1, 1500), item(8, "USB Cable", 2, 10)] },
  { _id: 2, customerId: 2, status: "shipped",   orderedAt: day("2026-01-18"), items: [item(3, "Headphones", 1, 200), item(4, "Speaker", 2, 80)] },
  { _id: 3, customerId: 1, status: "shipped",   orderedAt: day("2026-02-03"), items: [item(5, "Coffee Maker", 1, 120)] },
  { _id: 4, customerId: 3, status: "shipped",   orderedAt: day("2026-02-14"), items: [item(2, "Laptop Air", 1, 1000), item(3, "Headphones", 1, 200)] },
  { _id: 5, customerId: 4, status: "cancelled", orderedAt: day("2026-02-20"), items: [item(6, "Kettle", 1, 40)] },
  { _id: 6, customerId: 2, status: "paid",      orderedAt: day("2026-03-02"), items: [item(6, "Kettle", 2, 40), item(8, "USB Cable", 3, 10)] },
  { _id: 7, customerId: 3, status: "paid",      orderedAt: day("2026-03-09"), items: [item(1, "Laptop Pro", 1, 1500)] },
  { _id: 8, customerId: 1, status: "pending",   orderedAt: day("2026-03-21"), items: [item(3, "Headphones", 2, 200)] },
  { _id: 9, customerId: 5, status: "paid",      orderedAt: day("2026-03-25"), items: [item(5, "Coffee Maker", 1, 120), item(6, "Kettle", 1, 40)] },
]);

shop.employees.insertMany([
  { _id: 1, name: "Grace", department: "Management",  salary: 9000, managerId: null },
  { _id: 2, name: "Hugo",  department: "Engineering", salary: 7000, managerId: 1 },
  { _id: 3, name: "Ines",  department: "Sales",       salary: 6000, managerId: 1 },
  { _id: 4, name: "Jun",   department: "Engineering", salary: 5500, managerId: 2 },
  { _id: 5, name: "Kira",  department: "Engineering", salary: 5500, managerId: 2 },
  { _id: 6, name: "Liam",  department: "Sales",       salary: 4000, managerId: 3 },
  { _id: 7, name: "Mona",  department: "Engineering", salary: 4500, managerId: 4 },
]);

// 100,000 events for the index and batch chapters, sent in batches of 10,000.
const types = ["view", "click", "cart", "purchase"];
const start = Date.UTC(2026, 0, 1);
for (let batch = 0; batch < 10; batch++) {
  const docs = [];
  for (let i = 1; i <= 10000; i++) {
    const n = batch * 10000 + i;
    docs.push({
      _id: n,
      customerId: 1 + (n % 5000),
      type: types[Math.floor(n / 7) % 4],
      createdAt: new Date(start + n * 60000),
    });
  }
  shop.events.insertMany(docs, { ordered: false });
}

print("Ready: " + shop.getCollectionNames().sort().map((c) => c + " " + shop[c].countDocuments()).join(", "));
