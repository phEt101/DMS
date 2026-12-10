import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

/** Keep a render-time exception from leaving the whole app as a blank page. */
export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render failed', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return <main role="alert" style={{ maxWidth: 760, margin: '10vh auto', padding: 32, color: '#1c2540', fontFamily: 'system-ui, sans-serif' }}>
        <h1>เกิดข้อผิดพลาดในการแสดงผล</h1>
        <p>โหลดหน้านี้ไม่สำเร็จ กรุณารีเฟรชหน้า หากยังเกิดซ้ำ ให้ส่งข้อความด้านล่างมาเพื่อตรวจสอบ</p>
        <pre style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', padding: 16, borderRadius: 8, background: '#eef0f5' }}>{this.state.error.message}</pre>
        <button type="button" onClick={() => window.location.reload()}>รีเฟรชหน้า</button>
      </main>
    }
    return this.props.children
  }
}
