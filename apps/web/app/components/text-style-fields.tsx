import {
  projectTextFonts,
  textLineHeights,
  defaultTextLineHeight,
  type ProjectTextAlign,
  type ProjectTextCase,
} from '@ag-go-video-editor/shared';
import { Button, ColorPicker, Dropdown, Input, Select, type MenuProps } from 'antd';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Ban,
  Bold,
  CaseSensitive,
  Italic,
  Underline,
  UnfoldVertical,
} from 'lucide-react';
import { defaultTextFontStack, loadAllTextFonts } from '../lib/text-fonts';
import {
  applyTextPreset,
  getTextStyleProperties,
  isTextPresetActive,
  textPresets,
} from '../lib/text-style';
import type { TimelineTextStyle } from '../lib/timeline';

interface TextStyleFieldsProps {
  text: TimelineTextStyle;
  onChange: (changes: Partial<TimelineTextStyle>) => void;
  onContentChange: (content: string) => void;
  onContentEditEnd: () => void;
}

const defaultFontValue = 'default';
const textSizes = [5, 6, 8, 10, 12, 15, 18, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200];
const alignOptions: { key: ProjectTextAlign; label: string; icon: typeof AlignLeft }[] = [
  { key: 'left', label: 'Căn trái', icon: AlignLeft },
  { key: 'center', label: 'Căn giữa', icon: AlignCenter },
  { key: 'right', label: 'Căn phải', icon: AlignRight },
];
const caseOptions: { key: ProjectTextCase; label: string }[] = [
  { key: 'none', label: 'Như đã gõ' },
  { key: 'upper', label: 'VIẾT HOA' },
  { key: 'lower', label: 'viết thường' },
  { key: 'title', label: 'Viết Hoa Đầu Từ' },
];

function formatLineHeight(value: number): string {
  return value.toLocaleString('vi-VN', { minimumFractionDigits: 1 });
}

// Phần chữ của bảng thuộc tính theo bố cục CapCut web: phông chữ, định dạng, màu, kiểu cài sẵn.
export function TextStyleFields({
  text,
  onChange,
  onContentChange,
  onContentEditEnd,
}: TextStyleFieldsProps) {
  const align = text.align ?? 'center';
  const AlignIcon = alignOptions.find((option) => option.key === align)?.icon ?? AlignCenter;
  const lineHeight = text.lineHeight ?? defaultTextLineHeight;
  const sizes = textSizes.includes(text.size)
    ? textSizes
    : [...textSizes, text.size].sort((left, right) => left - right);
  const alignMenu: MenuProps = {
    selectable: true,
    selectedKeys: [align],
    items: alignOptions.map(({ key, label, icon: Icon }) => ({
      key,
      label,
      icon: <Icon size={14} />,
    })),
    onClick: ({ key }) =>
      onChange({ align: key === 'center' ? undefined : (key as ProjectTextAlign) }),
  };
  const caseMenu: MenuProps = {
    selectable: true,
    selectedKeys: [text.textCase ?? 'none'],
    items: caseOptions.map(({ key, label }) => ({ key, label })),
    onClick: ({ key }) =>
      onChange({ textCase: key === 'none' ? undefined : (key as ProjectTextCase) }),
  };
  const lineHeightMenu: MenuProps = {
    selectable: true,
    selectedKeys: [String(lineHeight)],
    items: textLineHeights.map((value) => ({ key: String(value), label: formatLineHeight(value) })),
    onClick: ({ key }) => {
      const value = Number(key);
      onChange({ lineHeight: value === defaultTextLineHeight ? undefined : value });
    },
  };
  const toggle = (key: 'bold' | 'italic' | 'underline', label: string, Icon: typeof Bold) => (
    <Button
      type="text"
      className={`text-format-toggle${text[key] ? ' text-format-toggle-active' : ''}`}
      icon={<Icon size={16} />}
      aria-label={label}
      aria-pressed={Boolean(text[key])}
      title={label}
      onClick={() =>
        onChange(key === 'bold' ? { bold: !text.bold } : { [key]: !text[key] || undefined })
      }
    />
  );

  return (
    <>
      <label className="properties-field">
        <span>Nội dung</span>
        <Input.TextArea
          autoSize={{ minRows: 3, maxRows: 8 }}
          maxLength={500}
          value={text.content}
          onChange={(event) => onContentChange(event.currentTarget.value)}
          onBlur={onContentEditEnd}
        />
      </label>

      <div className="properties-field">
        <span>Phông chữ</span>
        <Select
          className="text-font-select"
          aria-label="Phông chữ"
          value={text.font ?? defaultFontValue}
          onOpenChange={(open) => {
            if (open) {
              void loadAllTextFonts();
            }
          }}
          onChange={(value: string) =>
            onChange({ font: value === defaultFontValue ? undefined : value })
          }
          options={[
            {
              value: defaultFontValue,
              label: <span style={{ fontFamily: defaultTextFontStack }}>Mặc định</span>,
            },
            ...projectTextFonts.map((font) => ({
              value: font.id,
              label: (
                <span style={{ fontFamily: `"${font.family}", ${defaultTextFontStack}` }}>
                  {font.label}
                </span>
              ),
            })),
          ]}
        />
      </div>

      <div className="properties-field">
        <span>Định dạng</span>
        <div className="text-format-bar">
          <Select
            className="text-size-select"
            aria-label="Cỡ chữ"
            value={text.size}
            onChange={(size: number) => onChange({ size })}
            options={sizes.map((size) => ({ value: size, label: String(size) }))}
          />
          {toggle('bold', 'Chữ đậm', Bold)}
          {toggle('italic', 'Chữ nghiêng', Italic)}
          {toggle('underline', 'Gạch chân', Underline)}
          <Dropdown menu={alignMenu} trigger={['click']}>
            <Button
              type="text"
              className="text-format-toggle"
              icon={<AlignIcon size={16} />}
              aria-label="Căn lề"
              title="Căn lề"
            />
          </Dropdown>
          <Dropdown menu={caseMenu} trigger={['click']}>
            <Button
              type="text"
              className={`text-format-toggle${text.textCase ? ' text-format-toggle-active' : ''}`}
              icon={<CaseSensitive size={16} />}
              aria-label="Kiểu chữ hoa"
              title="Kiểu chữ hoa"
            />
          </Dropdown>
          <Dropdown menu={lineHeightMenu} trigger={['click']}>
            <Button
              type="text"
              className="text-format-toggle"
              icon={<UnfoldVertical size={16} />}
              aria-label="Giãn dòng"
              title={`Giãn dòng ${formatLineHeight(lineHeight)}`}
            />
          </Dropdown>
        </div>
      </div>

      <div className="properties-field">
        <span>Màu chữ</span>
        <ColorPicker
          className="properties-color"
          disabledAlpha
          showText
          value={text.color}
          onChangeComplete={(color) => onChange({ color: color.toHexString().toUpperCase() })}
        />
      </div>

      <div className="properties-field">
        <span>Kiểu cài sẵn</span>
        <div className="text-preset-grid">
          {textPresets.map((preset) => {
            const isActive = isTextPresetActive(text, preset);

            return (
              <button
                key={preset.id}
                type="button"
                className={`text-preset-tile${isActive ? ' text-preset-tile-active' : ''}`}
                aria-label={preset.label}
                aria-pressed={isActive}
                title={preset.label}
                onClick={() => {
                  const { color, strokeColor, strokeWidth, backgroundColor, shadow } =
                    applyTextPreset(text, preset);
                  onChange({ color, strokeColor, strokeWidth, backgroundColor, shadow });
                }}
              >
                {preset.id === 'none' ? (
                  <Ban size={18} aria-hidden="true" />
                ) : (
                  <span
                    className="text-preset-sample"
                    style={getTextStyleProperties({ ...preset.look, bold: true }, 14)}
                  >
                    Text
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
