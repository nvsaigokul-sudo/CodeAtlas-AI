import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema({
  item: { type: String, required: true },
  amount: { type: Number, required: true },
});

export const OrderModel = mongoose.model('Order', orderSchema);
