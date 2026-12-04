import { formatPrice } from './price.js';

export default function App({ cents = 900 }) {
  return <h1>Order total: {formatPrice(cents)}</h1>;
}
