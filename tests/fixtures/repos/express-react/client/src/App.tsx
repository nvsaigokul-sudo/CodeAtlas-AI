import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { OrdersPage } from './pages/OrdersPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/orders" element={<OrdersPage />} />
      </Routes>
    </BrowserRouter>
  );
}
