import { Component, type ErrorInfo, type ReactNode } from "react";

// 画布级错误边界：任一节点渲染抛错时保住整页，给出重试入口
export class CanvasErrorBoundary extends Component<{ children: ReactNode; title: string; description: string; retryLabel: string }, { hasError: boolean }> {
    state = { hasError: false };

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error("[canvas] render error", error, info.componentStack);
    }

    render() {
        if (!this.state.hasError) return this.props.children;
        return (
            <div className="grid h-full place-items-center bg-stone-50 p-6 text-center dark:bg-stone-950">
                <div className="max-w-sm space-y-3">
                    <p className="text-base font-medium text-stone-800 dark:text-stone-100">{this.props.title}</p>
                    <p className="text-sm text-stone-500">{this.props.description}</p>
                    <button type="button" className="rounded-md bg-stone-900 px-3 py-1.5 text-sm text-white dark:bg-stone-100 dark:text-stone-900" onClick={() => this.setState({ hasError: false })}>
                        {this.props.retryLabel}
                    </button>
                </div>
            </div>
        );
    }
}
