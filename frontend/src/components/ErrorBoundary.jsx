import { Component } from 'react';

// Keeps a bug on one page from leaving visitors with a blank screen.
export default class ErrorBoundary extends Component {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div role="alert" className="min-h-[70vh] flex flex-col items-center justify-center gap-4 p-6 text-center">
                <h1 className="text-2xl font-bold text-white">Something went wrong on this page</h1>
                <p className="text-gray-400">Reloading usually fixes it. Your links are safe.</p>
                <div className="flex gap-3">
                    <button type="button" onClick={() => window.location.reload()} className="px-6 py-3 btn-primary text-white font-semibold rounded-lg">Reload</button>
                    <a href="/" className="px-6 py-3 glass-hover text-gray-200 rounded-lg">Go home</a>
                </div>
            </div>
        );
    }
}
