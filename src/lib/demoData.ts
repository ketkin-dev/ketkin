export const DEFAULT_NOTE_VI = `Mật khẩu ngân hàng — đừng để ai thấy dòng này
STK: 0071001234567  |  Ngân hàng ABC
Mật khẩu: Tr@nMinh2026
Ghi chú: tài khoản phụ, chỉ dùng để nhận tiền từ khách.`;

export const DEFAULT_NOTE_EN = `Bank password — don't let anyone see this line
Account: 0071001234567  |  ABC Bank
Password: Tr@nMinh2026
Note: secondary account, used only to receive payments from clients.`;

export const FOLDER_LABELS_VI = ['Khách hàng A', 'Mật khẩu ngân hàng', 'Giấy tờ tùy thân'];
export const FOLDER_LABELS_EN = ['Client A', 'Bank password', 'ID documents'];

export const INIT_USER = {
  id: 7290322358,
  first_name: 'Minh',
  last_name: 'Trần',
  username: 'minh_dev',
  language_code: 'vi',
};

export type DemoItem = { title: string; type: 'note' | 'credential' | 'file' };
export const DEMO_ITEMS: DemoItem[] = [
  { title: 'Mật khẩu ngân hàng', type: 'credential' },
  { title: 'Hợp đồng thuê nhà.pdf', type: 'file' },
  { title: 'Ghi chú cuộc họp 12/11', type: 'note' },
];
