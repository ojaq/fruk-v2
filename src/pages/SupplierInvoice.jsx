import React, { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useAppUi } from '../context/AppUiContext'
import { Button, Row, Col, Card, CardHeader, CardBody, Input, CardFooter } from 'reactstrap'
import DataTable from 'react-data-table-component'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import Select from 'react-select'

const SupplierInvoice = () => {
  const { num } = useParams()
  const { currentWeek } = useAppUi()
  const activeWeek = num ? Number(num) : currentWeek
  const { orders, weeks, registeredUsers, fetchOrdersForWeek, fetchOrdersByChannel } = useAuth()
  const [grouped, setGrouped] = useState([])
  const [searchText, setSearchText] = useState('')
  const [selectedSupplier, setSelectedSupplier] = useState([])
  const [selectedChannel, setSelectedChannel] = useState([])

  const highlightText = (text, search) => {
    if (!search) return text
    const regex = new RegExp(`(${search})`, 'gi')
    return text.replace(regex, '<mark>$1</mark>')
  }

  useEffect(() => {
    const weekId = weeks.find(w => w.week_code === `W${activeWeek}`)?.id
    if (!activeWeek) fetchOrdersByChannel()
    else if (weekId) fetchOrdersForWeek(weekId)
  }, [weeks, activeWeek])

  useEffect(() => {
    const relevant = (orders || [])
      .filter(o => {
        if (!activeWeek) return true
        const weekCode = weeks.find(w => w.id === o.week_id)?.week_code
        return weekCode === `W${activeWeek}`
      })

    const supplierMap = {}

    relevant.forEach(o => {
      const supplierObj = registeredUsers.find(u => u.id === o.supplier_id) || {}
      const supplierName =
        supplierObj.namaSupplier || supplierObj.nama_supplier ||
        supplierObj.name || 'unknown'

      const prod = o.registration_products || {}
      const label = `${prod.nama_produk || ''} ${prod.ukuran || ''} ${prod.satuan || ''}`.trim()
      const jumlah = Number(o.jumlah)
      const hpp = Number(prod.hpp || 0)
      const channel = (o.channel || 'offline').toLowerCase()
      const key = `${channel}|${supplierName}|${label}|${o.catatan || ''}`

      if (!supplierMap[key]) {
        supplierMap[key] = {
          channel,
          namaSupplier: supplierName,
          produk: label + (o.catatan ? ` (${o.catatan})` : ''),
          pemesanList: {},
          jumlah: 0,
          hpp
        }
      }

      supplierMap[key].jumlah += jumlah
      supplierMap[key].pemesanList[o.pemesan] =
        (supplierMap[key].pemesanList[o.pemesan] || 0) + jumlah
    })

    const bySupplier = {}

    Object.values(supplierMap).forEach(item => {
      const adjustedHPP = item.hpp < 1000 ? item.hpp * 1000 : item.hpp
      const entry = {
        ...item,
        hpp: item.hpp,
        total: item.jumlah * adjustedHPP,
        pemesanCombined: Object.entries(item.pemesanList)
          .map(([name, qty]) => `${name}(${qty})`).join(', ')
      }
      const supplierKey = `${item.channel}|${item.namaSupplier}`
      if (!bySupplier[supplierKey]) {
        bySupplier[supplierKey] = {
          supplier: item.namaSupplier,
          channel: item.channel,
          items: []
        }
      }
      bySupplier[supplierKey].items.push(entry)
    })

    const arr = Object.values(bySupplier).map((group, i) => {
      const totalQty = group.items.reduce((a, b) => a + b.jumlah, 0)
      const totalHarga = group.items.reduce((a, b) => a + b.total, 0)
      return {
        id: i + 1,
        supplier: group.supplier,
        channel: group.channel,
        items: group.items,
        totalQty,
        totalHarga
      }
    })

    setGrouped(arr.sort((a, b) =>
      a.supplier.toLowerCase().localeCompare(b.supplier.toLowerCase())
    ))
  }, [orders, weeks, activeWeek, registeredUsers])

  const sendInvoice = (supplier, items, weekNum, channel) => {
    const formattedChannel = channel.charAt(0).toUpperCase() + channel.slice(1)
    const date = new Date()
    const todayStr = date.toISOString().split('T')[0]
    const dueDate = new Date(date)
    dueDate.setDate(dueDate.getDate() + 2)
    const dueStr = dueDate.toISOString().split('T')[0]

    const doc = new jsPDF('p', 'mm', 'a4')
    const logoUrl = '/logo.jpg'

    const img = new Image()
    img.src = logoUrl
    img.onload = () => {
      doc.addImage(img, 'JPEG', 10, 10, 40, 40)

      doc.setFontSize(26)
      doc.setFont('helvetica', 'bold')
      const title = `Supplier Invoice - ${supplier} - ${formattedChannel} ` + `${weekNum ? `Minggu ke-${weekNum}` : 'Semua Minggu'}`
      const wrapped = doc.splitTextToSize(title, 120)

      wrapped.forEach((line, i) => {
        doc.text(line, 195, 20 + (i * 10), { align: 'right' })
      })

      doc.setFontSize(12)
      doc.setFont('helvetica', 'normal')
      doc.text(`Tanggal: ${todayStr}`, 195, 50, { align: 'right' })
      doc.text(`Jatuh Tempo: ${dueStr}`, 195, 60, { align: 'right' })

      doc.setFont('helvetica', 'bold')
      const totalBayar = items.reduce((a, b) => a + Number(b.total), 0)
      doc.text(`Balance Due: Rp${totalBayar.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`, 195, 70, { align: 'right' })

      doc.setFontSize(10)
      doc.text('Bazaar FRUK', 15, 50)
      doc.setFont('helvetica', 'normal')
      doc.text('Indonesia', 15, 55)
      doc.text('desofita@gmail.com', 15, 60)

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      doc.text(`Untuk: ${supplier} (${formattedChannel})`, 15, 70)

      const table = []
      let totalQty = 0

      table.push(['Produk', 'Pemesan', 'Jumlah', 'Harga Satuan', 'Total Bayar'])

      items.forEach(item => {
        const qty = Number(item.jumlah)
        const rawUnit = Number(item.hpp)
        const unit = rawUnit < 1000 ? rawUnit * 1000 : rawUnit
        const total = Number(item.total)

        table.push([
          item.produk,
          item.pemesanCombined,
          qty,
          `Rp${unit.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`,
          `Rp${total.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
        ])

        totalQty += qty
      })

      table.push([
        'TOTAL',
        '',
        totalQty,
        '',
        `Rp${totalBayar.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
      ])

      autoTable(doc, {
        startY: 78,
        head: [table[0]],
        body: table.slice(1),
        styles: {
          fontSize: 9,
          cellPadding: 2,
          fillColor: [255, 255, 255]
        },
        headStyles: {
          fillColor: [224, 224, 224],
          textColor: 20
        },
        alternateRowStyles: {
          fillColor: [255, 255, 255]
        },
        didParseCell: data => {
          if (data.row.index === table.length - 2) {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.fillColor = [224, 224, 224]
          }
        }
      })

      const finalY = doc.lastAutoTable.finalY || 100

      doc.setFontSize(11)
      doc.setFont('helvetica', 'normal')
      doc.text('Catatan:', 15, finalY + 10)
      doc.text(`Invoice ${formattedChannel.toLowerCase()} untuk ${weekNum ? `minggu ke-${weekNum}` : 'semua minggu'}`, 15, finalY + 15)

      const matchedUser = registeredUsers.find(
        u => u.namaSupplier?.trim().toLowerCase() === supplier.trim().toLowerCase()
      )
      const paymentLine = matchedUser
        ? `Pembayaran dapat dilakukan melalui:\n${(matchedUser.namaBank || '-').toUpperCase()} - ${matchedUser.noRekening || '-'}\n${matchedUser.namaPenerima || '-'}`
        : 'Pembayaran dapat dilakukan melalui:\n-'

      doc.text(paymentLine, 15, finalY + 25)

      doc.save(`Supplier Invoice - ${supplier} - ${formattedChannel} ${weekNum ? `Minggu ke-${weekNum}` : 'Semua Minggu'}.pdf`)
    }
  }

  const generateInvoiceSheet = () => {
    const doc = new jsPDF('p', 'mm', 'a4')
    let y = 20

    doc.setFontSize(14)
    doc.text(`Supplier Invoice - ${activeWeek ? `Minggu ${activeWeek}` : 'Semua Minggu'}`, 14, y)
    y += 5

    const table = []
    table.push(['No', 'Nama Supplier', 'Produk', 'Pemesan', 'Jumlah', 'Harga Satuan', 'Total Harga'])

    let no = 1
    let grandTotalQty = 0
    let grandTotal = 0

    filteredGrouped.forEach(group => {
      let firstRow = true

      group.items.forEach(item => {
        const formatPrice = (val) => {
          const num = parseFloat(val)
          if (!num || num <= 0) return '-'
          const adjusted = num < 1000 ? num * 1000 : num
          return `Rp${adjusted.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
        }
        table.push([
          firstRow ? no : '',
          firstRow ? group.supplier : '',
          item.produk,
          item.pemesanCombined,
          item.jumlah,
          formatPrice(item.hpp),
          formatPrice(item.total)
        ])
        firstRow = false
      })

      table.push([
        '',
        `${group.supplier} Total`,
        '',
        '',
        group.totalQty,
        '',
        (() => {
          const num = parseFloat(group.totalHarga)
          if (!num || num <= 0) return '-'
          const adjusted = num < 1000 ? num * 1000 : num
          return `Rp${adjusted.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
        })()
      ])

      grandTotalQty += group.totalQty
      grandTotal += group.totalHarga
      no++
    })

    table.push([
      '',
      'TOTAL',
      '',
      '',
      grandTotalQty,
      '',
      (() => {
        const num = parseFloat(grandTotal)
        if (!num || num <= 0) return '-'
        const adjusted = num < 1000 ? num * 1000 : num
        return `Rp${adjusted.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`
      })()
    ])

    autoTable(doc, {
      startY: y,
      head: [table[0]],
      body: table.slice(1),
      styles: {
        fontSize: 9,
        cellPadding: 2,
        fillColor: [255, 255, 255]
      },
      headStyles: {
        fillColor: [224, 224, 224],
        textColor: 20
      },
      alternateRowStyles: {
        fillColor: [255, 255, 255]
      },
      didParseCell: data => {
        const txt = data.cell.raw?.toString().toLowerCase()
        if (txt?.includes('total')) {
          data.cell.styles.fontStyle = 'bold'
          data.cell.styles.fillColor = [240, 240, 240]
        }
      }
    })

    // const staticMatched = registeredUsers.find(
    //   u => u.namaSupplier?.trim().toLowerCase() === supplier.trim().toLowerCase()
    // )
    // const staticPaymentLine = staticMatched
    //   ? `Pembayaran dapat dilakukan melalui:\n${(staticMatched.namaBank || '-').toUpperCase()} - ${staticMatched.noRekening || '-'}\n${staticMatched.namaPenerima || '-'}`
    //   : 'Pembayaran dapat dilakukan melalui:\n-'
    // const endY = doc.lastAutoTable?.finalY || 100
    // doc.setFontSize(11)
    // doc.setFont('helvetica', 'normal')
    // doc.text(staticPaymentLine, 15, endY + 10)

    doc.save(`Supplier-Invoice-${activeWeek ? `Minggu-${activeWeek}` : 'Semua-Minggu'}.pdf`)
  }

  const filteredGrouped = grouped.filter(group => {
    const matchSupplier = selectedSupplier.length > 0 ? selectedSupplier.some(f => group.supplier === f.value) : true
    const matchChannel = selectedChannel.length > 0 ? selectedChannel.some(f => group.channel === f.value) : true
    const matchSearch = searchText
      ? group.items.some(item =>
        Object.values(item).some(val =>
          String(val).toLowerCase().includes(searchText.toLowerCase())
        )
      )
      : true
    return matchSupplier && matchChannel && matchSearch
  })

  return (
    <div className="container-fluid mt-4 px-1 px-sm-3 px-md-5">
      <Row className="mb-3 align-items-center">
        <Col xs="12" md="6">
          <h4>Supplier Invoice - {activeWeek ? `Minggu ${activeWeek}` : 'Semua Minggu'}</h4>
        </Col>
        <Col xs="12" md="6" className="text-end mt-2 mt-md-0">
          <Button
            color="danger"
            className="me-2"
            onClick={() => {
              setSearchText('')
              setSelectedSupplier([])
              setSelectedChannel([])
            }}
          >
            Reset Filter
          </Button>
          {grouped.length > 0 && (
            <Button
              color="success"
              onClick={() => generateInvoiceSheet()}
            >
              Generate All Invoice
            </Button>
          )}
        </Col>
      </Row>
      <Row className="mb-3">
        <Col xs="12" md="4" className="mb-2 mb-md-0">
          <Input
            placeholder="🔍 Cari..."
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
          />
        </Col>
        <Col xs="12" md="4" className="mb-2 mb-md-0">
          <Select
            options={[...new Map(grouped.map(g => [g.supplier, { label: g.supplier, value: g.supplier }])).values()]}
            placeholder="🔽 Filter Supplier"
            isClearable
            isSearchable
            isMulti
            value={selectedSupplier}
            onChange={setSelectedSupplier}
          />
        </Col>
        <Col xs="12" md="4" className="mb-2 mb-md-0">
          <Select
            options={[
              { label: 'Online', value: 'online' },
              { label: 'Offline', value: 'offline' }
            ]}
            placeholder="🌐 Filter Channel"
            isClearable
            isMulti
            value={selectedChannel}
            onChange={setSelectedChannel}
          />
        </Col>
      </Row>
      {filteredGrouped.map(group => (
        <Card key={group.id} className="mb-3">
          <CardHeader className="pt-3">
            <h5>
              {group.supplier} - {group.channel.charAt(0).toUpperCase() + group.channel.slice(1)}
            </h5>
          </CardHeader>
          <CardBody className="mb-2 p-0">
            <div className="overflow-auto">
              <DataTable
                columns={[
                  {
                    name: 'Produk',
                    cell: r => (
                      <div
                        dangerouslySetInnerHTML={{
                          __html: highlightText(r?.produk || '', searchText)
                        }}
                      />
                    ),
                    wrap: true,
                    width: '30%'
                  },
                  {
                    name: 'Pemesan',
                    cell: r => (
                      <div
                        dangerouslySetInnerHTML={{
                          __html: highlightText(
                            (r?.pemesanCombined || '').replace(/,\s*/g, ',<br/>'),
                            searchText
                          )
                        }}
                      />
                    ),
                    wrap: true,
                    width: '40%'
                  },
                  {
                    name: 'Jumlah',
                    cell: r => (
                      <div
                        dangerouslySetInnerHTML={{
                          __html: highlightText(String(r?.jumlah), searchText)
                        }}
                      />
                    ),
                    wrap: true,
                    width: '10%'
                  },
                  {
                    name: 'Harga Satuan',
                    cell: r => {
                      const hpp = parseFloat(r?.hpp)

                      const adjusted = !hpp || hpp <= 0
                        ? '-'
                        : `Rp${(hpp < 1000 ? hpp * 1000 : hpp).toLocaleString('id-ID', {
                          maximumFractionDigits: 0
                        })}`

                      return (
                        <div
                          dangerouslySetInnerHTML={{
                            __html: highlightText(adjusted, searchText)
                          }}
                        />
                      )
                    },
                    wrap: true,
                    width: '10%'
                  },
                  {
                    name: 'Total Harga',
                    cell: r => {
                      const total = parseFloat(r?.total)

                      const adjusted = !total || total <= 0
                        ? '-'
                        : `Rp${(total < 1000 ? total * 1000 : total).toLocaleString('id-ID', {
                          maximumFractionDigits: 0
                        })}`

                      return (
                        <div
                          dangerouslySetInnerHTML={{
                            __html: highlightText(adjusted, searchText)
                          }}
                        />
                      )
                    },
                    wrap: true,
                    width: '10%'
                  }
                ]}
                data={group.items}
                highlightOnHover
                responsive
              />
            </div>
          </CardBody>

          <CardFooter className="py-3">
            <Row>
              <Col xs="12" md="6" className="text-start mb-2 mb-md-0">
                <strong>Total Qty:</strong> {group.totalQty}
                &nbsp; | &nbsp;
                <strong>Total:</strong> Rp
                {group.totalHarga.toLocaleString('id-ID', {
                  maximumFractionDigits: 0
                })}
              </Col>

              <Col xs="12" md="6" className="text-end">
                <Button
                  color="primary"
                  size="sm"
                  onClick={() => sendInvoice(group.supplier, group.items, activeWeek, group.channel)}
                >
                  Generate Invoice {group.supplier}
                </Button>
              </Col>
            </Row>
          </CardFooter>
        </Card>
      ))}
    </div>
  )
}

export default SupplierInvoice
