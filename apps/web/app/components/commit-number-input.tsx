import { InputNumber, type InputNumberProps } from 'antd';
import { useRef, useState } from 'react';

interface CommitNumberInputProps extends Pick<
  InputNumberProps<number>,
  'aria-label' | 'min' | 'max' | 'step' | 'precision' | 'suffix'
> {
  value: number;
  onCommit: (value: number) => void;
}

// Chỉ báo số mới khi gõ xong (Enter, rời ô) hoặc bấm mũi tên, để mỗi lần nhập là một bước hoàn tác.
export function CommitNumberInput({ value, onCommit, ...inputProps }: CommitNumberInputProps) {
  const [draft, setDraft] = useState<number | null>(null);
  // Lúc rời ô, antd báo số đã kẹp giới hạn ngay trước onBlur nên state chưa kịp cập nhật.
  const draftRef = useRef<number | null>(null);
  const changeDraft = (next: number | null) => {
    draftRef.current = next;
    setDraft(next);
  };
  const commit = (next: number | null) => {
    changeDraft(null);

    if (next !== null && next !== value) {
      onCommit(next);
    }
  };

  return (
    <InputNumber<number>
      {...inputProps}
      className="properties-number"
      value={draft ?? value}
      onChange={changeDraft}
      onStep={commit}
      onBlur={() => commit(draftRef.current)}
      onPressEnter={() => commit(draftRef.current)}
    />
  );
}
