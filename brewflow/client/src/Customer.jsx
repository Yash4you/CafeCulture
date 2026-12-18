import React, { useRef, useEffect, useState } from 'react'
import {
  Home,
  BookOpen,
  ReceiptText,
  ConciergeBell,
  ShoppingBag,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Coffee,
  CupSoda,
  Leaf,
  Pizza,
  Hamburger,
  Sandwich,
  Utensils,
  BottleWine,
  Soup,
  Salad,
  CakeSlice,
  Boxes,
  ChefHat,
  Flame,
  Heart,
  Star,
  Clock3,
  Plus,
  Check,
  X,
  BellRing,
} from 'lucide-react'
import {
  unit,
  Brand,
  useStore,
  send,
  notify,
  Modal,
  Qty,
  Empty,
  money,
  api,
  error,
  details,
} from './shared'
import { Basket, Orders } from './Orders'
const icons = [
  Coffee,
  CupSoda,
  Leaf,
  Pizza,
  Hamburger,
  Sandwich,
  Utensils,
  BottleWine,
  Soup,
  Salad,
  CakeSlice,
  Boxes,
]
const filters = { diet: 'All', price: 1500, available: false, saved: false }
const read = (key) => JSON.parse(localStorage.getItem(key) || '[]')
const write = (key, val) => {
  localStorage.setItem(key, JSON.stringify(val))
  return val
}
function Veg({ item }) {
  return (
    <i
      className={'diet ' + (item.veg ? '' : 'meat')}
      aria-label={item.veg ? 'Vegetarian' : 'Non-vegetarian'}
      title={item.veg ? 'Vegetarian' : 'Non-vegetarian'}
    />
  )
}
function Dish({ item, add, initial }) {
  const [line, set] = useState(
    initial || {
      item: item._id,
      qty: 1,
      extras: [],
      spice: item.spicy ? 'Medium' : '',
      size: item.sizes[0]?.name || '',
      note: '',
    },
  )
  const update = (patch) => set({ ...line, ...patch })
  return (
    <div className="stack">
      <img src={item.image} alt={item.name} className="dishImage" />
      <div className="row">
        <Veg item={item} />
        <h2>{item.name}</h2>
      </div>
      <p>{item.description}</p>
      <div className="row muted">
        <Clock3 />
        {item.minutes} min · {money(item.price - item.discount)}
      </div>
      <small>
        Ingredients · {item.ingredients}
        <br />
        Allergens · {item.allergens || 'Ask our staff'}
      </small>
      {!!item.sizes.length && (
        <fieldset>
          <legend>Choose a size</legend>
          {item.sizes.map((s) => (
            <label className="row option" key={s.name}>
              <input
                type="radio"
                checked={line.size === s.name}
                onChange={() => update({ size: s.name })}
              />
              {s.name}
              <span className="ml-auto">{money(item.price - item.discount + s.price)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {item.spicy && (
        <label>
          Spice level
          <select value={line.spice} onChange={(e) => update({ spice: e.target.value })}>
            {['Mild', 'Medium', 'Hot'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      )}
      {!!item.extras.length && (
        <fieldset>
          <legend>Optional add-ons</legend>
          {item.extras.map((s) => (
            <label className="row option" key={s.name}>
              <input
                type="checkbox"
                checked={line.extras.includes(s.name)}
                onChange={(e) =>
                  update({
                    extras: e.target.checked
                      ? [...line.extras, s.name]
                      : line.extras.filter((x) => x !== s.name),
                  })
                }
              />
              {s.name}
              <span className="ml-auto">+ {money(s.price)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label>
        Cooking instructions
        <textarea
          placeholder="Less spicy, no onion…"
          maxLength={250}
          value={line.note}
          onChange={(e) => update({ note: e.target.value })}
        />
      </label>
      <div className="row bottom">
        <Qty qty={line.qty} change={(qty) => qty && update({ qty })} />
        <button className="primary grow" disabled={!item.available} onClick={() => add(line)}>
          {item.available ? (initial ? 'Update' : 'Add to cart') : 'Sold out'} ·{' '}
          {money(unit(item, line) * line.qty)}
        </button>
      </div>
    </div>
  )
}
function Banner({ items, open }) {
  const [slide, set] = useState(0)
  const offers = ['Caramel Iced Latte', 'Margherita Pizza', 'Chocolate Frappé']
    .map((n) => items.find((i) => i.name === n && i.available))
    .filter(Boolean)
  const item = offers[slide % offers.length] || items.find((i) => i.available)
  if (!item) return null
  return (
    <section
      className={'hero ' + (item.image.includes('latte') ? '' : 'alternate')}
      style={{ '--cover': 'url("' + item.image + '")' }}
    >
      <div className="special">
        <Sparkles /> Today’s special
      </div>
      <h2>{item.name}</h2>
      <p>{item.description}</p>
      <div className="row heroBuy">
        <button onClick={() => open(item)}>
          Order now <ArrowRight />
        </button>
        <strong>{money(item.price - item.discount)}</strong>
        {item.discount > 0 && <del>{money(item.price)}</del>}
      </div>
      {offers.length > 1 && (
        <>
          <div className="dots">
            {offers.map((o, i) => (
              <button
                key={o._id}
                aria-label={'Show ' + o.name}
                className={i === slide % offers.length ? 'on' : ''}
                onClick={() => set(i)}
              />
            ))}
          </div>
          <div className="arrows row">
            {[-1, 1].map((n) => (
              <button
                key={n}
                className="circle"
                aria-label={n < 0 ? 'Previous special' : 'Next special'}
                onClick={() => set((slide + n + offers.length) % offers.length)}
              >
                {n < 0 ? <ChevronLeft /> : <ChevronRight />}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
export default function Customer() {
  const data = useStore((s) => s.data)
  const { cafe, number, items, categories, orders, session } = data
  const [page, setPage] = useState('Home'),
    [modal, setModal] = useState(''),
    [dish, setDish] = useState(null),
    [edit, setEdit] = useState(-1)
  const [query, search] = useState(''),
    [category, choose] = useState(''),
    [filter, apply] = useState(filters)
  const [saved, save] = useState(() => read('favorites')),
    [recent, view] = useState(() => read('recent'))
  const [cart, setCart] = useState(data.cart)
  const rail = useRef(),
    queue = useRef(Promise.resolve())
  const count = cart.reduce((a, l) => a + l.qty, 0),
    active = orders.find((o) => !['Completed', 'Cancelled', 'Rejected', 'Pending'].includes(o.status))
  useEffect(() => {
    const k = 'checkout:' + session
    const pending = JSON.parse(localStorage.getItem(k) || '{}')
    const result = orders.find((o) => o._id === pending.order)
    if (result && result.status !== 'Pending') {
      localStorage.removeItem(k)
      if (
        result.paidAt &&
        JSON.stringify(cart) === JSON.stringify(JSON.parse(pending.fingerprint).lines)
      )
        setCart([])
    }
  }, [orders])
  const close = () => setModal('')
  const setLines = (lines) => {
    setCart(lines)
    queue.current = queue.current.then(() => api.post('/cart', { lines })).catch((e) => notify(error(e)))
  }
  const quantity = (index, qty) =>
    setLines(
      qty ? cart.map((l, i) => (i === index ? { ...l, qty } : l)) : cart.filter((_, i) => i !== index),
    )
  function open(item, index = -1) {
    view(write('recent', [item._id, ...recent.filter((id) => id !== item._id)].slice(0, 4)))
    setEdit(index)
    setDish(item)
    setModal('Dish')
  }
  function add(line) {
    setLines(edit >= 0 ? cart.map((l, i) => (i === edit ? line : l)) : [...cart, line])
    setModal(edit >= 0 ? 'Cart' : '')
    notify(edit >= 0 ? 'Cart updated' : dish.name + ' added to cart')
  }
  function navigate(next) {
    if (['Assistance', 'Cart'].includes(next)) return setModal(next)
    setPage(next)
    close()
    choose('')
    search('')
    apply(filters)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const nav = (name, Icon) => (
    <button className={page === name ? 'active' : ''} onClick={() => navigate(name)}>
      <Icon />
      {name}
      {name === 'Cart' && !!count && <b>{count}</b>}
      {name === 'My Orders' && active && <i />}
    </button>
  )
  const filtering =
    query || category || filter.diet !== 'All' || filter.available || filter.saved || filter.price < 1500
  const home = page === 'Home' && !filtering
  const results = items.filter(
    (i) =>
      (!category || i.category === category) &&
      (!filter.saved || saved.includes(i._id)) &&
      (!filter.available || i.available) &&
      (filter.diet === 'All' || i.veg === (filter.diet === 'Veg')) &&
      i.price - i.discount <= filter.price * 100 &&
      (i.name + ' ' + i.description).toLowerCase().includes(query.trim().toLowerCase()),
  )
  function card(i) {
    const index = cart.findLastIndex((l) => l.item === i._id),
      picked = saved.includes(i._id)
    return (
      <article className="food" key={i._id}>
        <div className="photo">
          <button aria-label={'Customize ' + i.name} onClick={() => open(i)}>
            <img loading="lazy" src={i.image} alt={i.name} />
          </button>
          {i.bestseller && (
            <span className="badge">
              <Flame />
              Bestseller
            </span>
          )}
          <button
            aria-label={'Save ' + i.name}
            aria-pressed={picked}
            className="circle heart"
            onClick={() =>
              save(write('favorites', picked ? saved.filter((x) => x !== i._id) : [...saved, i._id]))
            }
          >
            <Heart fill={picked ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="foodBody">
          <div className="row">
            <Veg item={i} />
            <button className="dishName" onClick={() => open(i)}>
              {i.name}
            </button>
          </div>
          <p>{i.description}</p>
          <div className="row meta">
            {i.rating && (
              <>
                <Star />
                {i.rating} <span>·</span>
              </>
            )}
            <Clock3 />
            {i.minutes} min
          </div>
          <div className="between">
            <strong>
              {money(i.price - i.discount)} {i.discount > 0 && <del>{money(i.price)}</del>}
            </strong>
            {!i.available ? (
              <small>Sold out</small>
            ) : index < 0 ? (
              <button className="add" onClick={() => open(i)}>
                Add <Plus />
              </button>
            ) : (
              <Qty qty={cart[index].qty} change={(n) => quantity(index, n)} />
            )}
          </div>
        </div>
      </article>
    )
  }
  const group = (name, list, Icon) =>
    list.length ? (
      <section className="group" key={name}>
        <div className="between sectionTitle">
          <h2>
            {name} {Icon && <Icon />}
          </h2>
          {home && (
            <button onClick={() => navigate('Menu')}>
              View all <ArrowRight />
            </button>
          )}
        </div>
        <div className="foods">{list.map(card)}</div>
      </section>
    ) : null
  const picks = items
    .filter((i) => i.featured)
    .sort((a, b) => Number(b.name === 'Margherita Pizza') - Number(a.name === 'Margherita Pizza'))
  return (
    <>
      <header>
        <div className="wrap between">
          <button onClick={() => navigate('Home')}>
            <Brand cafe={cafe} />
          </button>
          <nav>
            {nav('Home', Home)}
            {nav('Menu', BookOpen)}
            {nav('Cart', ShoppingBag)}
            {nav('My Orders', ReceiptText)}
            {nav('Assistance', ConciergeBell)}
          </nav>
          <div className="row actions">
            <button className="wait" onClick={() => navigate('Assistance')}>
              <ConciergeBell />
              Call Waiter
            </button>
            <button className="bag" aria-label="Open cart" onClick={() => navigate('Cart')}>
              <ShoppingBag />
              <span>Cart</span>
              <b>{count}</b>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap customer">
        {page === 'My Orders' ? (
          <Orders navigate={navigate} clear={() => setLines([])} />
        ) : (
          <>
            <div className="between welcome">
              <div>
                <h1>
                  {page === 'Home' ? 'Welcome to ' + cafe.name : 'Explore our menu'}
                  <svg viewBox="0 0 32 32" className="rays">
                    <path d="M5 14 9 3M12 19 25 9M16 26 28 25" />
                  </svg>
                </h1>
                <p>
                  <MapPin />
                  You are ordering from <b>Table No. {number}</b>
                </p>
              </div>
              <div className="row search">
                <Search />
                <input
                  type="search"
                  aria-label="Search menu"
                  placeholder="Search for dishes, drinks..."
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <button aria-label="Filters" onClick={() => setModal('Filters')}>
                  <SlidersHorizontal />
                </button>
              </div>
            </div>
            {cafe.paused && <p className="warning">Ordering is paused</p>}
            {home && <Banner items={items} open={open} />}
            <div className="categories">
              <div className="rail" ref={rail}>
                {[{ name: 'All', _id: '' }, ...categories].map((c, j) => {
                  const Icon = icons[j - 1] || LayoutGrid
                  return (
                    <button
                      className={category === c._id ? 'selected' : ''}
                      key={c.name}
                      onClick={(e) => {
                        choose(c._id)
                        e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                        if (c._id) window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                    >
                      <Icon />
                      {c.name}
                    </button>
                  )
                })}
              </div>
              <button
                className="circle more"
                aria-label="More categories"
                onClick={() => {
                  const r = rail.current
                  r.scrollTo({
                    left:
                      r.scrollLeft + r.clientWidth >= r.scrollWidth - 2
                        ? 0
                        : r.scrollLeft + r.clientWidth * 0.7,
                    behavior: 'smooth',
                  })
                }}
              >
                <ChevronRight />
              </button>
            </div>
            {home ? (
              <>
                {group('Chef’s Picks', picks.length ? picks : items.slice(0, 4), ChefHat)}
                {group(
                  'Bestsellers',
                  items.filter((i) => i.bestseller),
                  Flame,
                )}
                {group(
                  'Recently viewed',
                  recent.map((id) => items.find((i) => i._id === id)).filter(Boolean),
                  Clock3,
                )}
                {group(
                  'Special offers',
                  items.filter((i) => i.discount),
                  Sparkles,
                )}
              </>
            ) : results.length ? (
              group(
                category
                  ? categories.find((c) => c._id === category)?.name
                  : filtering
                    ? 'Search results'
                    : 'All dishes',
                results,
              )
            ) : (
              <Empty>
                No dishes found. <button onClick={() => navigate('Menu')}>Clear filters</button>
              </Empty>
            )}
          </>
        )}
        <footer>
          {cafe.name} · Table {number}{' '}
          {data.demo && (
            <>
              {' '}
              · Demo café · <a href="/kitchen">Kitchen</a> · <a href="/waiter">Waiter</a> ·{' '}
              <a href="/admin">Admin</a>
            </>
          )}
        </footer>
      </main>
      {count > 0 && (
        <button className="primary float" onClick={() => navigate('Cart')}>
          <ShoppingBag />
          View cart · {count}
        </button>
      )}
      {active && page !== 'My Orders' && (
        <button
          className={'primary float ' + (count ? 'above' : '')}
          onClick={() => navigate('My Orders')}
        >
          <BellRing />
          Track order
        </button>
      )}
      {modal && (
        <Modal title={modal === 'Dish' ? '' : modal === 'Cart' ? 'Your cart' : modal} close={close}>
          {modal === 'Dish' && <Dish item={dish} add={add} initial={cart[edit]} />}
          {modal === 'Filters' && (
            <div className="stack">
              <div className="row">
                {['All', 'Veg', 'Non-veg'].map((diet) => (
                  <button
                    key={diet}
                    className={filter.diet === diet ? 'primary' : 'btn'}
                    onClick={() => apply({ ...filter, diet })}
                  >
                    {diet}
                  </button>
                ))}
              </div>
              <label>
                Up to {money(filter.price * 100)}
                <input
                  type="range"
                  min="50"
                  max="1500"
                  step="25"
                  value={filter.price}
                  onChange={(e) => apply({ ...filter, price: +e.target.value })}
                />
              </label>
              {['available', 'saved'].map((k) => (
                <label key={k} className="row">
                  <input
                    type="checkbox"
                    checked={filter[k]}
                    onChange={() => apply({ ...filter, [k]: !filter[k] })}
                  />
                  {k === 'saved' ? 'My favorites' : 'Available now'}
                </label>
              ))}
              <div className="row">
                <button className="btn" onClick={() => apply(filters)}>
                  Reset
                </button>
                <button className="primary grow" onClick={close}>
                  Show {results.length} dishes
                </button>
              </div>
            </div>
          )}
          {modal === 'Assistance' && (
            <div className="stack">
              <p>What can we bring to Table {number}?</p>
              {['Call waiter', 'Water', 'Cutlery', 'Tissues'].map((type) => {
                const pending = data.requests.some((r) => r.type === type)
                return (
                  <button
                    key={type}
                    className="btn"
                    disabled={pending}
                    onClick={() => send('/requests', { type }, 'Your waiter has been notified')}
                  >
                    <ConciergeBell />
                    {type}
                    {pending ? ' · Requested' : ''}
                  </button>
                )
              })}
            </div>
          )}
          {modal === 'Cart' && (
            <Basket
              cart={cart}
              quantity={quantity}
              open={open}
              navigate={navigate}
              queue={queue}
              clear={() => setLines([])}
            />
          )}
        </Modal>
      )}
    </>
  )
}
