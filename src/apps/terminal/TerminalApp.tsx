import type { AppProps } from '../../os/apps';
import { useWm } from '../../os/windows/store';
import { TerminalView } from './TerminalView';

export function TerminalApp({ winId }: AppProps) {
  const focused = useWm((s) => s.focused === winId);
  return <TerminalView focused={focused} />;
}
