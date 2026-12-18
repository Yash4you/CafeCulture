import React, { useEffect, useState, useRef } from 'react'
import { create } from 'zustand'
import axios from 'axios'
import { io } from 'socket.io-client'
import { motion } from 'framer-motion'
import { X, Bell, Minus, Plus, Check } from 'lucide-react'
export const api = axios.create({
  baseURL: (import.meta.env.VITE_API || '') + '/api',
  headers: { 'X-BrewFlow': '1' },
  withCredentials: true,
  timeout: 25000,
})
export const link = (p) => api.defaults.baseURL + p
export const money = (n) =>
  '₹' + (Number(n || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
export const date = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })
export const time = (d) =>
  new Date(d).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
export const short = (o) => o._id.slice(-6).toUpperCase()
export const steps = [
  'Placed',
  'Accepted',
  'Preparing',
  'Almost Ready',
  'Ready to Serve',
  'Served',
  'Completed',
]
export const details = (l) => [l.size, l.spice, ...l.extras, l.note].filter(Boolean).join(' · ')
export const useStore = create(() => ({ data: null, toast: '', error: '', offline: false }))
let timer,
  refreshId = 0,
  audio
export function notify(toast) {
  useStore.setState({ toast })
  clearTimeout(timer)
  timer = setTimeout(() => useStore.setState({ toast: '' }), 3400)
}
export const error = (e) => e.response?.data?.error || e.message || 'Please try again'
export async function refresh() {
  const n = ++refreshId
  const { data } = await api.get(
    location.pathname.match(/^\/(admin|kitchen|waiter)/) ? '/staff' : '/state',
  )
  if (n === refreshId) useStore.setState({ data, error: '', offline: false })
}
export async function send(url, body = {}, message = '') {
  try {
    const { data } = await api.post(url, body)
    if (message) notify(message)
    await refresh()
    return data
  } catch (e) {
    notify(error(e))
    return null
  }
}
window.addEventListener(
  'pointerdown',
  () => {
    if (window.AudioContext) {
      audio ??= new AudioContext()
      audio.resume()
    }
  },
  { once: true },
)
export function useLive(staff, session) {
  useEffect(() => {
    if (!session) return
    const socket = io(import.meta.env.VITE_API || location.origin, {
      auth: { staff },
      withCredentials: true,
    })
    const update = () =>
      refresh().catch((e) => {
        if ([401, 403].includes(e.response?.status)) useStore.setState({ data: null, error: error(e) })
        else useStore.setState({ offline: true })
      })
    socket.on('connect', update)
    socket.on('refresh', (msg) => {
      update()
      if (!msg || !useStore.getState().data?.cafe.notifications) return
      notify(msg)
      if (audio) {
        const note = audio.createOscillator(),
          vol = audio.createGain()
        note.frequency.value = 740
        vol.gain.value = 0.085
        vol.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4)
        note.connect(vol).connect(audio.destination)
        note.start()
        note.stop(audio.currentTime + 0.4)
      }
      if (document.hidden && window.Notification?.permission === 'granted')
        navigator.serviceWorker?.ready.then((r) => r.showNotification('BrewFlow', { body: msg }))
    })
    const fallback = setInterval(() => {
      if (!socket.connected) update()
    }, 6000)
    window.addEventListener('online', update)
    return () => {
      socket.disconnect()
      clearInterval(fallback)
      window.removeEventListener('online', update)
    }
  }, [staff, session])
}
export function Alerts() {
  const [enabled, set] = useState(false),
    data = useStore((s) => s.data)
  if (!window.Notification || !data.cafe.notifications) return null
  return (
    <button
      className="btn"
      disabled={enabled}
      onClick={async () => {
        try {
          if ((await Notification.requestPermission()) !== 'granted')
            return notify('Allow notifications in browser settings')
          if (data.pushKey && navigator.serviceWorker) {
            const sw = await navigator.serviceWorker.ready
            const subscription = await sw.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: data.pushKey,
            })
            await api.post('/push', { subscription, staff: !!data.staff })
          }
          set(true)
          notify('Notifications enabled')
        } catch (e) {
          notify(error(e))
        }
      }}
    >
      {enabled ? <Check /> : <Bell />} Alerts
    </button>
  )
}
export function Brand({ cafe }) {
  return (
    <div className="brand">
      <img src={cafe?.logo || '/mark.svg'} alt="" />
      {cafe?.name || 'BrewFlow'}
    </div>
  )
}
export function Modal({ children, close, title }) {
  const dialog = useRef()
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
      aria-label={title}
    >
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="sheet"
      >
        <button aria-label="Close" className="circle close" onClick={close}>
          <X />
        </button>
        {title && <h2 className="pr-10">{title}</h2>}
        {children}
        <Toast />
      </motion.div>
    </dialog>
  )
}
export function Toast() {
  const message = useStore((s) => s.toast)
  return message ? (
    <div className="toast" role="status">
      {message}
    </div>
  ) : null
}
export function Qty({ qty, change }) {
  return (
    <div className="qty">
      <button aria-label="Decrease quantity" onClick={() => change(qty - 1)}>
        <Minus />
      </button>
      {qty}
      <button disabled={qty >= 30} aria-label="Increase quantity" onClick={() => change(qty + 1)}>
        <Plus />
      </button>
    </div>
  )
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
export function useNow() {
  const [now, set] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [])
  return now
}
export const unit = (item, l) =>
  item.price -
  item.discount +
  (item.sizes.find((s) => s.name === l.size)?.price || 0) +
  item.extras.filter((s) => l.extras.includes(s.name)).reduce((a, b) => a + b.price, 0)
