const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PembayaranInterior = sequelize.define('pembayaran_interior', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  penjualan_interior_id: { type: DataTypes.INTEGER, allowNull: false },
  tipe: {
    type: DataTypes.ENUM('DP', 'TERMIN_1', 'TERMIN_2', 'TERMIN_3', 'PELUNASAN_AKHIR', 'PELUNASAN_PENUH'),
    allowNull: false,
  },
  jumlah: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
  tanggal: { type: DataTypes.DATEONLY, allowNull: false },
  bukti_bayar: { type: DataTypes.STRING(255) },
  catatan: { type: DataTypes.TEXT },
  created_by: { type: DataTypes.INTEGER },
  metode: { type: DataTypes.STRING(30), allowNull: true },
  rekening: { type: DataTypes.STRING(120), allowNull: true },
  request_key: { type: DataTypes.STRING(100), allowNull: true },
}, {
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: false,
  indexes: [{ unique: true, name: 'payment_interior_request', fields: ['penjualan_interior_id', 'request_key'] }],
});

module.exports = PembayaranInterior;
