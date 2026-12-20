import {
  connect,
  branch,
  atomic,
  Cafe,
  env,
  prod,
  uri,
  Item,
  Category,
  User,
  Staff,
  Table,
  Coupon,
  Guest,
  Visit,
  Order,
  Review,
  Invoice,
  Payment,
} from './db.js'
import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
const menu = [
  [
    'Coffee',
    'food0',
    'Freshly ground Arabica, espresso and velvety milk',
    'Cappuccino|Café Latte|Flat White|Vanilla Latte|Hazelnut Mocha',
    139,
  ],
  [
    'Cold Coffee',
    'pick1',
    'Espresso, chilled milk, chocolate and whipped cream',
    'Chocolate Frappé|Mocha Shake|Hazelnut Frappe|Iced Mocha',
    189,
  ],
  [
    'Tea',
    'food1',
    'Slow-brewed tea leaves, milk and aromatic spices',
    'Masala Chai|Ginger Tea|Cardamom Chai|Mumbai Cutting Chai',
    69,
  ],
  [
    'Pizza',
    'pick0',
    'San Marzano tomatoes, fresh mozzarella and basil',
    'Margherita Pizza|Farmhouse Pizza|Paneer Tikka Pizza|Chicken Tikka Pizza|Extra Cheese Pizza',
    199,
  ],
  [
    'Burgers',
    'pick2',
    'Crispy patty, cheddar, lettuce and house sauce',
    'Crispy Chicken Burger|Aloo Tikki Burger|Paneer Burger|Double Chicken Burger',
    219,
  ],
  [
    'Sandwiches',
    'food3',
    'Toasted bread, sliced tomato, cucumber and cheese',
    'Veg Club Sandwich|Grilled Paneer Sandwich|Chicken Club Sandwich|Bombay Cheese Toast',
    149,
  ],
  [
    'Pasta',
    'pick3',
    'Penne in creamy garlic sauce with mushrooms and herbs',
    'Alfredo Pasta|Pesto Cream Pasta|Chicken Alfredo|Cheesy Penne',
    249,
  ],
  [
    'Beverages',
    'food2',
    'Fresh lime, mint, crushed ice and soda',
    'Mint Mojito|Fresh Lime Soda|Ginger Lime Fizz|Basil Lemonade',
    119,
  ],
  [
    'Chinese',
    'food4',
    'Wok-tossed noodles, crunchy vegetables and soy sauce',
    'Veg Hakka Noodles|Chilli Garlic Noodles|Chicken Noodles|Schezwan Noodles',
    189,
  ],
  [
    'Snacks',
    'food5',
    'Golden potato fries and our signature dip',
    'Classic Fries|Peri Peri Fries|Masala Fries|Loaded Cheese Fries',
    109,
  ],
  [
    'Desserts',
    'food6',
    'Dark chocolate brownie, vanilla ice cream and fudge',
    'Sizzling Brownie|Walnut Brownie|Choco Chip Cookies|Cookie Platter|Brownie Sundae',
    159,
  ],
  [
    'Combos',
    'food7',
    'House burger, crispy fries and a chilled cola',
    'Classic Veg Combo|Chicken Burger Combo|Paneer Combo|Double Cheese Combo',
    299,
  ],
]
const options = (names, prices) => names.map((name, i) => ({ name, price: prices[i] * 100 }))
export async function seed() {
  if (prod || !uri.split('?')[0].match(/\/brewflow_(demo|test\w*)$/))
    throw Error('Seed requires a development database named brewflow_demo or brewflow_test*')
  if (await branch()) return
  await atomic(async () => {
    // Publish the branch only after all of its sample records exist.
    const cafe = new Cafe({
      slug: env.BRANCH || 'brewflow',
      name: 'BrewFlow',
      address: '12 Park Street, Bengaluru, Karnataka',
      open: '00:00',
      close: '00:00',
      sandbox: true,
    })
    for (const role of ['admin', 'chef', 'waiter']) {
      const user = await User.create({
        cafe,
        email: role + '@brewflow.test',
        password: await bcrypt.hash('BrewDemo!24', 12),
        active: true,
      })
      await Staff.create({ cafe, user, role, name: 'Demo ' + role })
    }
    const tables = await Table.insertMany(
      Array.from({ length: 20 }, (_, i) => ({
        cafe,
        number: String(i + 1).padStart(2, '0'),
        capacity: 4,
      })),
    )
    let picks = []
    for (const [i, [group, img, description, names, base]] of menu.entries()) {
      const category = await Category.create({ name: group, cafe })
      const drink = [0, 1, 2, 7].includes(i),
        sweet = drink || i === 10
      for (const [j, name] of names.split('|').entries()) {
        const item = await Item.create({
          cafe,
          category,
          name,
          description,
          image: '/images/' + (name.includes('Cookie') ? 'food8' : img) + '.webp',
          ingredients: name + ', ' + description,
          allergens: drink
            ? 'May contain milk and nuts'
            : 'Gluten, dairy. May contain eggs, soy and nuts',
          price: (base + j * 20) * 100,
          minutes: drink ? 5 : 10 + i,
          veg: !name.includes('Chicken'),
          spicy: !sweet,
          available: true,
          bestseller: !j && [1, 3, 5, 10].includes(i),
          featured: !j && [1, 3, 4, 6].includes(i),
          sizes: options(['Regular', 'Medium', 'Large'], [0, i === 3 ? 100 : 40, i === 3 ? 200 : 80]),
          extras: sweet
            ? options(['Vanilla syrup', 'Chocolate drizzle'], [29, 39])
            : options(['Extra cheese', 'Extra toppings'], [49, 39]),
        })
        if (!j) picks.push(item)
      }
      if (i === 1)
        await Item.create({
          cafe,
          category,
          name: 'Caramel Iced Latte',
          image: '/images/latte.webp',
          description: 'Rich espresso, silky milk & a golden caramel drizzle.',
          ingredients: 'Arabica espresso, milk, ice and caramel',
          allergens: 'Milk',
          price: 22900,
          discount: 5000,
          minutes: 6,
          veg: true,
          available: true,
          sizes: options(['Regular', 'Large'], [0, 60]),
          extras: options(['Extra espresso', 'Oat milk'], [49, 39]),
        })
    }
    for (const [code, kind, value, minimum] of [
      ['BREW10', 'percent', 10, 100],
      ['SAVE50', 'fixed', 5000, 300],
      ['CAFE15', 'percent', 15, 500],
      ['HAPPY', 'percent', 20, 150],
      ['COMBO', 'fixed', 3000, 250],
    ])
      await Coupon.create({
        cafe,
        code,
        kind,
        value,
        minimum: minimum * 100,
        expires: Date.now() + 31536000000,
        limit: 500,
        active: true,
        ...(code === 'HAPPY' ? { start: '15:00', end: '17:00' } : {}),
        combo: code === 'COMBO' ? ['Combos'] : [],
      })
    for (let i = 0; i < 48; i++) {
      const table = tables[i % 20],
        item = picks[i % 12],
        at = new Date(Date.now() - (i * 8 + 1) * 3600000)
      const visit = await Visit.create({ cafe, table, generation: -i - 1, closedAt: at })
      const guest = await Guest.create({ cafe, visit, table, generation: visit.generation, expires: at })
      const subtotal = item.price,
        tax = Math.round(subtotal * 0.05),
        total = subtotal + tax,
        method = ['UPI', 'Card', 'Wallet'][i % 3]
      const order = await Order.create({
        cafe,
        guest,
        table,
        number: table.number,
        key: 'seed-' + i,
        createdAt: at,
        paidAt: at,
        lines: [
          {
            item,
            name: item.name,
            image: item.image,
            category: menu[i % 12][0],
            qty: 1,
            unit: subtotal,
            ready: true,
          },
        ],
        subtotal,
        tax,
        taxRate: 5,
        total,
        tip: 0,
        discount: 0,
        eta: 15,
        status: 'Completed',
        paymentStatus: 'Paid',
        fulfilment: 'Delivered',
        history: [
          'Placed',
          'Accepted',
          'Preparing',
          'Almost Ready',
          'Ready to Serve',
          'Served',
          'Completed',
        ].map((status, k) => ({ status, at: new Date(+at + k * (2 + (i % 4)) * 60000) })),
        transactionId: 'sample-' + i,
        method,
        invoiceNumber: 'BF-SAMPLE-' + i,
        branch: cafe.toObject(),
      })
      await Invoice.create({ cafe, order, number: order.invoiceNumber })
      await Payment.create({
        cafe,
        order,
        amount: total,
        status: 'Paid',
        transactionId: order.transactionId,
        history: [{ status: 'Paid', at }],
      })
      await Review.create({
        cafe,
        order,
        overall: 5,
        food: 5,
        service: 4,
        comment: i % 2 ? 'Loved the food!' : 'Great service',
        dishes: [{ item, rating: i < 3 ? 4 : 5 }],
      })
    }
    await cafe.save()
  })
}
if (process.argv[1] === import.meta.filename) {
  await connect()
  await seed()
  await mongoose.disconnect()
  console.log('Demo ready')
}
