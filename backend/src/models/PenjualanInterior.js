const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PenjualanInterior = sequelize.define('penjualan_interior', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  faktur: { type: DataTypes.ENUM('FAKTUR', 'NON_FAKTUR'), allowNull: false },
  no_po: { type: DataTypes.STRING(50), allowNull: false },
  nama_customer: { type: DataTypes.STRING(100), allowNull: false },
  nama_pt_npwp: { type: DataTypes.STRING(150), allowNull: true, defaultValue: null },
  no_hp: { type: DataTypes.STRING(20), allowNull: true, defaultValue: null },
  no_npwp: { type: DataTypes.STRING(30) },
  pakai_ppn: { type: DataTypes.TINYINT(1), defaultValue: 0 },
  ppn_persen: { type: DataTypes.ENUM('10', '11'), defaultValue: null },
  biaya_assembly: { type: DataTypes.DECIMAL(15, 2), allowNull: true, defaultValue: null },
  biaya_kirim: { type: DataTypes.DECIMAL(15, 2), allowNull: true, defaultValue: null },
  tanggal: { type: DataTypes.DATEONLY, allowNull: false },
  status: { type: DataTypes.ENUM('DRAFT', 'ACTIVE', 'COMPLETED', 'DIBATALKAN'), defaultValue: 'DRAFT' },
  alasan_batal: { type: DataTypes.TEXT, allowNull: true, defaultValue: null },
  dibatalkan_pada: { type: DataTypes.DATE, allowNull: true, defaultValue: null },
  dibatalkan_oleh: { type: DataTypes.INTEGER, allowNull: true, defaultValue: null },
  alamat_provinsi_id: { type: DataTypes.INTEGER, defaultValue: null },
  alamat_kabupaten_id: { type: DataTypes.INTEGER, defaultValue: null },
  alamat_kecamatan_id: { type: DataTypes.INTEGER, defaultValue: null },
  alamat_kelurahan_id: { type: DataTypes.INTEGER, defaultValue: null },
  alamat_detail: { type: DataTypes.TEXT, defaultValue: null },
  alamat_kode_pos: { type: DataTypes.STRING(10), defaultValue: null },
  is_test: { type: DataTypes.TINYINT(1), allowNull: false, defaultValue: 0 },
  created_by: { type: DataTypes.INTEGER },
}, {
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
});

module.exports = PenjualanInterior;
