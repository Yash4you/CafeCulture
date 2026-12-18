import React, { useState, useEffect, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, useParams } from 'react-router-dom'
import '@fontsource-variable/playfair-display'
import '@fontsource-variable/inter'
import './style.css'
import { Brand, Toast, useStore, useLive, api, refresh, error } from './shared'
import Customer from './Customer'
const Staff = lazy(() => import('./Staff'))
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
function App({ role }) {
  const { token } = useParams()
  const { data, error: issue, offline } = useStore()
  const [loading, set] = useState(true)
  useLive(!!role, data?.session || data?.staff?._id)
  useEffect(() => {
    async function boot() {
      try {
        if (!role) {
          if (token) await api.post('/scan', { token })
          else
            try {
              await refresh()
              return
            } catch (e) {
              if (e.response?.status !== 401) throw e
              if ((await api.get('/health')).data.demo) await api.post('/scan', { token: 'demo' })
              else throw e
            }
        }
        await refresh()
      } catch (e) {
        useStore.setState({ error: error(e) })
      } finally {
        set(false)
      }
    }
    boot()
  }, [])
  const skeleton = (
    <div className="wrap py-12">
      <Brand />
      <div className="skeleton animate-pulse" />
    </div>
  )
  if (loading) return skeleton
  return (
    <Suspense fallback={skeleton}>
      {offline && (
        <p role="alert" className="warning">
          Connection interrupted · Reconnecting…
        </p>
      )}
      {role ? (
        <Staff role={role} />
      ) : data ? (
        <Customer />
      ) : (
        <div className="login">
          <div className="panel stack">
            <Brand />
            <h2>Scan your table QR</h2>
            <p>{issue}</p>
            <button className="primary" onClick={() => location.reload()}>
              Try again
            </button>
          </div>
        </div>
      )}
      <Toast />
    </Suspense>
  )
}
createRoot(document.querySelector('#root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/menu/table/:token" element={<App />} />
      {['admin', 'kitchen', 'waiter'].map((role) => (
        <Route key={role} path={'/' + role} element={<App role={role} />} />
      ))}
      <Route path="*" element={<App />} />
    </Routes>
  </BrowserRouter>,
)
