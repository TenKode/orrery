import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  readonly exec: string;
  readonly pid: number;
  readonly children: ReactNode;
}

interface State {
  readonly error: Error | null;
}

/** Contains a crashing application inside its window, reported as a process fault. */
export class Fault extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[orrery] ${this.props.exec} faulted`, error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="win-fault" role="alert">
        <div className="win-fault-head">PROCESS FAULT</div>
        <div>
          {this.props.exec}[{this.props.pid}]: terminated on unhandled exception
        </div>
        <div className="win-fault-msg">{this.state.error.message}</div>
        <button type="button" className="ui-btn" onClick={() => this.setState({ error: null })}>
          Restart process
        </button>
      </div>
    );
  }
}
