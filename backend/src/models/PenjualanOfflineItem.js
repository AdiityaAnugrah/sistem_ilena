const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PenjualanOfflineItem = sequelize.define('penjualan_offline_items', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  penjualan_offline_id: { type: DataTypes.INTEGER, allowNull: false },
  // Nullable for manually entered Lunarea items, which do not exist in master barang.
  barang_id: { type: DataTypes.STRING(50), allowNull: true },
  nama_barang: { type: DataTypes.STRING(150), allowNull: true },
  kode_barang: { type: DataTypes.STRING(50), allowNull: true },
  deskripsi: { type: DataTypes.TEXT, allowNull: true },
  berat_kg: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
  varian_nama: { type: DataTypes.STRING(50), defaultValue: null },
  varian_id: { type: DataTypes.STRING(10), defaultValue: null },
  qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  harga_satuan: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
  diskon: { type: DataTypes.FLOAT, defaultValue: 0 },
  subtotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
}, { timestamps: false });

module.exports = PenjualanOfflineItem;
