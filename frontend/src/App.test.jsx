import { expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import App from './App.jsx';

it('renders the total', () => {
  expect(renderToString(<App cents={1234} />)).toContain('SGD 12.34');
});
