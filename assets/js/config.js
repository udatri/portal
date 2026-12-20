/**
 * Pengaturan portal.
 *   sekolah : nama cadangan di header/footer bila Data Siswa tidak dapat dihubungi
 *             (nama utama diambil otomatis dari Data Siswa > Pengaturan > Profil Sekolah).
 *   hubUrl  : alamat aplikasi Data Siswa (pusat login). Kosongkan untuk otomatis:
 *             localhost -> <origin>/datasiswa
 *             hosting   -> alamat yang sedang dibuka tanpa /portal/
 *                          (folder portal/ diletakkan DI DALAM folder Data Siswa, sehingga
 *                          https://{kode}.domain.sch.id/portal/ memakai Data Siswa sekolah itu)
 *
 * Jangan isi hubUrl untuk multi-sekolah: satu nilai tetap akan mengunci semua sekolah
 * ke satu Data Siswa.
 */
window.PORTAL_CONFIG = {
  sekolah: '',
  hubUrl: ''
};
