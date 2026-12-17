import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../supabaseClient'
import { fetchAllRows, fetchProductFilterOptions, fetchProductsPage, PRODUCT_COLUMNS, useDebouncedValue } from '../api/query'
import DataTable from 'react-data-table-component'
import { Button, Col, Input, Label, Row, Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap'
import Swal from 'sweetalert2'
import { Check, Edit, Trash2, X } from 'react-feather'
import Select from 'react-select'
import { FilePond, registerPlugin } from 'react-filepond'
import 'filepond/dist/filepond.min.css'
import FilePondPluginImageExifOrientation from 'filepond-plugin-image-exif-orientation'
import FilePondPluginImagePreview from 'filepond-plugin-image-preview'
import FilePondPluginFileValidateType from 'filepond-plugin-file-validate-type'
import 'filepond-plugin-image-preview/dist/filepond-plugin-image-preview.min.css'
import ProductImage from '../components/ProductImage'
import { uploadProductImage } from '../utils/imageUtils'

registerPlugin(
  FilePondPluginImagePreview,
  FilePondPluginFileValidateType,
  FilePondPluginImageExifOrientation
)

const mapProductRow = (p, regById) => {
  const owner = regById[p.owner_id]
  return {
    id: p.id,
    ownerId: p.owner_id,
    namaProduk: p.nama_produk,
    jenisProduk: p.jenis_produk,
    keterangan: p.keterangan,
    satuan: p.satuan,
    ukuran: p.ukuran,
    hjk: p.hjk,
    hpp: p.hpp,
    aktif: p.aktif,
    imageUrl: p.image_url,
    isDeleted: p.is_deleted,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    namaSupplier: owner?.namaSupplier || owner?.name || null,
    namaBank: owner?.namaBank || null,
    noRekening: owner?.noRekening || null,
    noTelp: owner?.noTelp || null,
    namaPenerima: owner?.namaPenerima || null,
    _owner: owner?.name || null
  }
}

const MasterSupplier = () => {
  const { registeredUsers, user, saveProductData } = useAuth()
  const [rows, setRows] = useState([])
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(10)
  const [totalRows, setTotalRows] = useState(0)
  const [searchText, setSearchText] = useState('')
  const debouncedSearch = useDebouncedValue(searchText)
  const [filterSupplier, setFilterSupplier] = useState(null)
  const [filterJenis, setFilterJenis] = useState(null)
  const [jenisOptions, setJenisOptions] = useState([])
  const [namaOptions, setNamaOptions] = useState([])
  const [editModal, setEditModal] = useState(false)
  const [editForm, setEditForm] = useState(null)
  const [editOwner, setEditOwner] = useState(null)
  const [loading, setLoading] = useState(false)
  const [file, setFile] = useState([])
  const [imagePreview, setImagePreview] = useState({ open: false, url: '' })
  const [showNamaSuggestions, setShowNamaSuggestions] = useState(false)

  const regById = useMemo(() => {
    const map = {}
    ;(registeredUsers || []).forEach(u => { map[u.id] = u })
    return map
  }, [registeredUsers])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, count } = await fetchProductsPage({
        ownerId: filterSupplier?.value || undefined,
        search: debouncedSearch,
        jenis: filterJenis?.value || undefined,
        aktif: true,
        page,
        perPage
      })
      setRows((data || []).map(p => mapProductRow(p, regById)))
      setTotalRows(count || 0)
    } catch (error) {
      console.error(error)
      Swal.fire('Error', 'Gagal mengambil produk', 'error')
    } finally {
      setLoading(false)
    }
  }, [page, perPage, debouncedSearch, filterSupplier, filterJenis, regById])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, filterSupplier, filterJenis])

  useEffect(() => {
    fetchProductFilterOptions()
      .then(data => {
        setJenisOptions((data.jenis || []).map(j => ({ label: j, value: j })))
        setNamaOptions(data.nama || [])
      })
      .catch(error => console.error(error))
  }, [])

  const getOwnerProducts = async (ownerName) => {
    const owner = (registeredUsers || []).find(u => u.name === ownerName)
    if (!owner) throw new Error('Owner not found')
    const raw = await fetchAllRows(() => supabase
      .from('products')
      .select(PRODUCT_COLUMNS)
      .eq('owner_id', owner.id)
      .eq('is_deleted', false))
    return raw.map(p => mapProductRow(p, regById))
  }

  const handleEdit = (row) => {
    setEditForm({ ...row })
    setFile([])
    setEditOwner(row._owner)
    setEditModal(true)
  }

  const toggleAktif = async (row) => {
    const isActivating = !row.aktif

    if (!isActivating) {
      const result = await Swal.fire({
        html: `
          <h4>Nonaktifkan produk</h4>
          <strong>"${row.namaProduk}"?</strong><br/><br/>
          Produk akan disembunyikan dari halaman ini.<br/>
          Kamu bisa mengaktifkannya kembali di halaman<br/><br/>
          "<strong>Data Supplier - ${row._owner}</strong>".
        `,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Lanjutkan',
        cancelButtonText: 'Batal'
      })
      if (!result.isConfirmed) return
    }

    setLoading(true)
    try {
      const updatedList = await getOwnerProducts(row._owner)
      const idx = updatedList.findIndex(p => p.id === row.id)
      if (idx === -1) throw new Error('Data tidak ditemukan')
      updatedList[idx].aktif = isActivating
      await saveProductData(row._owner, updatedList)
      await load()

      const actionText = isActivating ? 'diaktifkan' : 'dinonaktifkan'
      const revertStatus = !isActivating

      const result = await Swal.fire({
        title: 'Berhasil',
        text: `Produk "${row.namaProduk}" berhasil ${actionText}.`,
        icon: 'success',
        showCancelButton: true,
        confirmButtonText: 'Undo',
        cancelButtonText: 'Tutup'
      })

      if (result.isConfirmed) {
        const revertedList = await getOwnerProducts(row._owner)
        const revertIdx = revertedList.findIndex(p => p.id === row.id)
        if (revertIdx !== -1) {
          revertedList[revertIdx].aktif = revertStatus
          await saveProductData(row._owner, revertedList)
          await load()
        }
        Swal.fire('Dibatalkan', `Status produk dikembalikan ke sebelumnya.`, 'info')
      }
    } catch (error) {
      console.error('Error toggling product status:', error)
      Swal.fire('Error', 'Gagal mengubah status produk', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleEditSave = async () => {
    setLoading(true)
    try {
      let imageUrl = editForm.imageUrl
      if (file.length > 0 && file[0].file) {
        try {
          imageUrl = await uploadProductImage(file[0].file)
        } catch (uploadErr) {
          console.error('Upload exception:', uploadErr)
          const message = uploadErr?.message || ''
          if (message.includes('row-level security') || uploadErr?.statusCode === '403') {
            Swal.fire('Error', 'Storage tidak dikonfigurasi dengan benar. Silakan hubungi admin untuk mengatur bucket storage.', 'error')
          } else {
            Swal.fire('Error', message ? `Gagal upload gambar: ${message}` : 'Gagal upload gambar. Silakan coba lagi.', 'error')
          }
          setLoading(false)
          return
        }
      }
      const updatedList = await getOwnerProducts(editOwner)
      const actualIndex = updatedList.findIndex(item => item.id === editForm.id)
      if (actualIndex !== -1) {
        updatedList[actualIndex] = { ...editForm, imageUrl }
        await saveProductData(editOwner, updatedList)
        await load()
        setEditModal(false)
        Swal.fire('Berhasil', 'Data produk berhasil diupdate', 'success')
      } else {
        updatedList.push({ ...editForm, imageUrl })
        await saveProductData(editOwner, updatedList)
        await load()
        setEditModal(false)
        Swal.fire('Berhasil', 'Data produk berhasil ditambahkan', 'success')
      }
    } catch (err) {
      Swal.fire('Error', 'Gagal update produk', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (row) => {
    const result = await Swal.fire({
      title: `Hapus produk "${row.namaProduk}"?`,
      text: 'Data ini akan dihapus secara permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Hapus',
      cancelButtonText: 'Batal'
    })
    if (!result.isConfirmed) return
    setLoading(true)
    try {
      const ownerProducts = await getOwnerProducts(row._owner)
      const target = ownerProducts.find(p => p.id === row.id)
      if (!target) {
        throw new Error('Data tidak ditemukan')
      }
      target.isDeleted = true
      await saveProductData(row._owner, ownerProducts)
      await load()
      Swal.fire('Dihapus!', `Produk "${row.namaProduk}" berhasil dihapus.`, 'success')
    } catch (error) {
      console.error('Error deleting product:', error)
      Swal.fire('Error', 'Gagal menghapus produk', 'error')
    } finally {
      setLoading(false)
    }
  }

  const columns = [
    { name: 'No', selector: (row, i) => (page - 1) * perPage + i + 1, width: '60px', wrap: true },
    { name: 'Nama Supplier', selector: row => row.namaSupplier, wrap: true },
    { name: 'Nama Produk', selector: row => row.namaProduk, wrap: true },
    {
      name: 'Gambar',
      cell: row => row.imageUrl ? (
        <ProductImage
          src={row.imageUrl}
          alt={row.namaProduk}
          size="thumb"
          style={{ width: 60, height: 60, objectFit: 'cover', cursor: 'pointer', borderRadius: 6, border: '1px solid #eee' }}
          onClick={(url) => setImagePreview({ open: true, url })}
        />
      ) : <span className="text-muted">-</span>,
      width: '100px',
      wrap: true
    },
    {
      name: 'Detail Produk',
      selector: row => { return `${row.jenisProduk} ${row.ukuran} ${row.satuan}` },
      wrap: true
    },
    {
      name: 'HPP',
      selector: row => {
        const hpp = parseFloat(row.hpp)
        if (!hpp || hpp <= 0) return '-'
        const adjustedValue = hpp < 1000 ? hpp * 1000 : hpp
        return `Rp${adjustedValue.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
      },
      wrap: true
    },
    {
      name: 'HJK',
      selector: row => {
        const hjk = parseFloat(row.hjk)
        if (!hjk || hjk <= 0) return '-'
        const adjustedValue = hjk < 1000 ? hjk * 1000 : hjk
        return `Rp${adjustedValue.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
      },
      width: "120px",
      wrap: true
    },
    { name: 'Keterangan', selector: row => row.keterangan || '-', wrap: true },
    { name: 'Bank', selector: row => row.namaBank || '-', wrap: true, width: "120px", },
    { name: 'Penerima', selector: row => row.namaPenerima || '-', wrap: true, width: "150px", },
    { name: 'No Rekening', selector: row => row.noRekening || '-', wrap: true, width: "150px", },
    { name: 'No Telp', selector: row => row.noTelp || '-', wrap: true, width: "150px", },
    ...(user?.role === 'admin' || user?.role === 'dev' ? [
      {
        name: 'Aksi',
        cell: (row, i) => (
          <>
            <Button size="sm" color={row.aktif ? "success" : "danger"} className="me-2" onClick={() => toggleAktif(row)} disabled={loading}>
              {row.aktif ? <Check size={16} /> : <X size={16} />}
            </Button>
            <Button size="sm" color="warning" className="me-2" onClick={() => handleEdit(row)} disabled={loading}>
              <Edit size={16} />
            </Button>
            <Button size="sm" color="danger" onClick={() => handleDelete(row)} disabled={loading}>
              <Trash2 size={16} />
            </Button>
          </>
        ),
        width: '150px',
        wrap: true
      }] : [])
  ]

  const supplierOptions = useMemo(() => {
    const seen = new Set()
    const opts = []
    ;(registeredUsers || []).forEach(u => {
      const label = u.namaSupplier || u.name
      if (!label || seen.has(label)) return
      seen.add(label)
      opts.push({ label, value: u.id })
    })
    return opts
  }, [registeredUsers])

  const filteredNamaProduk = (namaOptions || []).filter(n =>
    n.toLowerCase().includes((editForm?.namaProduk || '').toLowerCase())
  )

  return (
    <div className="container-fluid mt-4 px-1 px-sm-3 px-md-5">
      <Row>
        <Col md="6">
          <h4>Master Data Supplier</h4>
        </Col>
        <Col md="6" className="text-end">
          <Button color="danger" onClick={() => {
            setSearchText('')
            setFilterSupplier(null)
            setFilterJenis(null)
          }}>
            Reset Filter
          </Button>
        </Col>
      </Row>

      <Row className="mt-3 mb-4">
        <Col xs="12" md="4" className="mb-2 mb-md-0">
          <Input
            placeholder="🔍 Cari apa aja..."
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
          />
        </Col>
        <Col xs="12" md="4" className="mb-2 mb-md-0">
          <Select
            options={supplierOptions}
            placeholder="🔽 Filter Supplier"
            isClearable
            isSearchable
            value={filterSupplier}
            onChange={setFilterSupplier}
          />
        </Col>
        <Col xs="12" md="4">
          <Select
            options={jenisOptions}
            placeholder="🔽 Filter Jenis"
            isClearable
            isSearchable
            value={filterJenis}
            onChange={setFilterJenis}
          />
        </Col>
      </Row>

      <div className="border overflow-auto" style={{ minHeight: 200 }}>
        <DataTable
          columns={columns}
          data={rows}
          pagination
          paginationServer
          paginationTotalRows={totalRows}
          paginationPerPage={perPage}
          paginationRowsPerPageOptions={[10, 25, 50, 100]}
          onChangePage={nextPage => setPage(nextPage)}
          onChangeRowsPerPage={(nextPerPage, nextPage) => {
            setPerPage(nextPerPage)
            setPage(nextPage)
          }}
          progressPending={loading}
          noDataComponent="Belum ada data supplier aktif"
          responsive
          highlightOnHover
        />
      </div>


      {editModal && (
        <Modal isOpen={editModal} toggle={() => setEditModal(!editModal)} centered size="lg">
          <ModalHeader toggle={() => setEditModal(!editModal)}>
            {editForm?.id ? 'Edit Produk' : 'Tambah Produk'}
          </ModalHeader>
          <ModalBody>
            <Row className="mb-2">
              <Col xs="12" sm="6" md="12" className="mb-2 mb-md-3">
                <Label>Nama Produk *</Label>
                <div style={{ position: 'relative' }}>
                  <Input
                    value={editForm.namaProduk}
                    onChange={e => {
                      setEditForm(f => ({ ...f, namaProduk: e.target.value }))
                      setShowNamaSuggestions(true)
                    }}
                    onFocus={() => setShowNamaSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowNamaSuggestions(false), 150)}
                    disabled={loading}
                    placeholder="Masukkan nama produk"
                  />

                  {showNamaSuggestions &&
                    editForm.namaProduk &&
                    filteredNamaProduk.length > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          width: '100%',
                          background: '#fff',
                          border: '1px solid #ddd',
                          borderTop: 'none',
                          zIndex: 1000,
                          maxHeight: '200px',
                          overflowY: 'auto'
                        }}
                      >
                        {filteredNamaProduk.map((n, i) => (
                          <div
                            key={i}
                            style={{
                              padding: '8px',
                              cursor: 'pointer'
                            }}
                            onMouseDown={() => {
                              setEditForm(f => ({ ...f, namaProduk: n }))
                              setShowNamaSuggestions(false)
                            }}
                          >
                            {n}
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              </Col>
              <Col xs="12" sm="6" md="4" className="mb-2 mb-md-3">
                <Label>Jenis Produk *</Label>
                <Input
                  type="select"
                  value={editForm.jenisProduk}
                  onChange={e => setEditForm(f => ({ ...f, jenisProduk: e.target.value }))}
                >
                  <option value="">Pilih Jenis</option>
                  <option value="Makanan">Makanan</option>
                  <option value="Minuman">Minuman</option>
                  <option value="Frozen Food">Frozen Food</option>
                  <option value="Toiletries">Toiletries</option>
                  <option value="Buku">Buku</option>
                  <option value="Pakaian">Pakaian</option>
                  <option value="Kebutuhan Rumah Tangga">Kebutuhan Rumah Tangga</option>
                  <option value="Mainan">Mainan</option>
                  <option value="Aksesoris">Aksesoris</option>
                </Input>
              </Col>
              <Col xs="6" sm="3" md="2" className="mb-2 mb-md-3">
                <Label>Ukuran *</Label>
                <Input type="number" value={editForm.ukuran} onChange={e => setEditForm({ ...editForm, ukuran: e.target.value })} />
              </Col>
              <Col xs="6" sm="3" md="2" className="mb-2 mb-md-3">
                <Label>Satuan *</Label>
                <Input value={editForm.satuan} onChange={e => setEditForm({ ...editForm, satuan: e.target.value })} />
              </Col>
              <Col xs="6" sm="3" md="2" className="mb-2 mb-md-3">
                <Label>HPP *</Label>
                <Input type="number" value={editForm.hpp} onChange={e => setEditForm({ ...editForm, hpp: e.target.value })} />
              </Col>
              <Col xs="6" sm="3" md="2" className="mb-2 mb-md-3">
                <Label>HJK *</Label>
                <Input type="number" value={editForm.hjk} onChange={e => setEditForm({ ...editForm, hjk: e.target.value })} />
              </Col>
              <Col xs="12" md="12" className="mb-2 mb-md-2">
                <Label>Keterangan</Label>
                <Input type="textarea" value={editForm.keterangan} onChange={e => setEditForm({ ...editForm, keterangan: e.target.value })} />
              </Col>
              <Col xs="12" md="12">
                <Label>Gambar Produk</Label>
                <FilePond
                  files={file}
                  onupdatefiles={setFile}
                  allowMultiple={false}
                  maxFiles={1}
                  name="image"
                  maxFileSize="5MB"
                  acceptedFileTypes={['image/jpeg', 'image/png', 'image/svg+xml']}
                  labelIdle={`<span class="text-center" style="cursor: pointer;">
                  Drag & Drop your files or <span class='filepond--label-action'>Browse</span>
                  <br/>
                  <small class="text-muted d-block mb-0">Only image files (jpeg, png, svg) are allowed. </small>
                </span>`}
                  labelFileTypeNotAllowed="File type not supported!"
                  credits={false}
                  allowImagePreview={true}
                />
                {editForm.imageUrl && file.length === 0 && (
                  <div className="text-center mt-2">
                    <ProductImage
                      src={editForm.imageUrl}
                      alt="Preview"
                      size="preview"
                      style={{ maxWidth: 180, maxHeight: 180, borderRadius: 8, border: '1px solid #eee' }}
                      autoLoad={true}
                    />
                    <div className="text-muted small mt-1">Gambar saat ini</div>
                  </div>
                )}
              </Col>
            </Row>
          </ModalBody>
          <ModalFooter>
            <Button color="primary" onClick={handleEditSave}>
              Update
            </Button>
            <Button color="secondary" onClick={() => setEditModal(false)}>
              Batal
            </Button>
          </ModalFooter>
        </Modal>
      )}

      <Modal isOpen={imagePreview.open} toggle={() => setImagePreview({ open: false, url: '' })} centered size="xl">
        <ModalBody className="text-center p-0 bg-dark">
          {imagePreview.url && (
            <ProductImage
              src={imagePreview.url}
              alt="Preview"
              size="full"
              style={{ maxWidth: '100%', maxHeight: '80vh', margin: 'auto', display: 'block' }}
              autoLoad={true}
            />
          )}
        </ModalBody>
      </Modal>
    </div>
  )
}

export default MasterSupplier