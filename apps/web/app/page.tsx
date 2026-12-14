import { LocalVideoEditor } from './components/local-video-editor';

// Trang dựng sẵn được gắn s-maxage một năm nên CDN/proxy giữ HTML cũ sau khi triển khai; render động để mỗi lần mở đều lấy bản mới.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  return <LocalVideoEditor />;
}
