import React from 'react';
import { isChunkError, reloadOnce } from '../utils/freshBuild';

// Catches a page that breaks while drawing, so staff see a way out instead of
// a blank white screen (17 Dec 2026). With `page`, only the page area is
// replaced and the sidebar and tab bar stay usable.
export default class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error, info) {
        console.error('Page error:', error, info?.componentStack);
        try {
            localStorage.setItem('kap_last_error', JSON.stringify({
                at: new Date().toISOString(),
                page: window.location.hash,
                message: String(error?.message || error).slice(0, 500),
            }));
        } catch { /* storage blocked */ }
        // A page file from an older build: reloading fetches the new one.
        if (isChunkError(error)) reloadOnce();
    }

    render() {
        const { error } = this.state;
        if (!error) return this.props.children;
        const { page } = this.props;
        const box = (
            <div className="jb-card text-center" style={{ padding: 28, maxWidth: 440, margin: page ? '40px auto' : '0 auto', background: '#fff', borderRadius: 24 }}>
                <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>This page didn't open properly</h2>
                <p style={{ fontSize: 14, color: '#6B7280', marginTop: 8 }}>
                    Nothing you saved is lost. Reload to try again{page ? ', or go back to your home page' : ''}.
                </p>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => window.location.reload()}
                        style={{ padding: '11px 20px', borderRadius: 999, fontWeight: 700, fontSize: 14, background: '#1F8A5B', color: '#fff', border: 0, cursor: 'pointer' }}>
                        Reload
                    </button>
                    <button type="button" onClick={() => { window.location.hash = '#/staff/dashboard'; this.setState({ error: null }); }}
                        style={{ padding: '11px 20px', borderRadius: 999, fontWeight: 700, fontSize: 14, background: '#F3F4F6', color: '#111827', border: 0, cursor: 'pointer' }}>
                        Go to my home
                    </button>
                </div>
            </div>
        );
        if (page) return box;
        return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: '#F6F5F1' }}>{box}</div>;
    }
}
