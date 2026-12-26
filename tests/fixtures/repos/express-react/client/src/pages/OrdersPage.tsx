import React, { useEffect, useState } from 'react';

export function OrdersPage() {
  const [orders, setOrders] = useState<unknown[]>([]);

  useEffect(() => {
    fetch('/api/orders')
      .then((res) => res.json())
      .then((data) => setOrders(data.items ?? []));
  }, []);

  async function submitOrder() {
    await fetch('/api/orders', { method: 'POST', body: JSON.stringify({ item: 'book' }) });
  }

  return (
    <div>
      <h1>Orders ({orders.length})</h1>
      <button onClick={submitOrder}>Create</button>
    </div>
  );
}
