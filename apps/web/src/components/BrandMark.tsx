export const BrandMark = ({
  className = 'brand-glass',
  source = `${import.meta.env.BASE_URL}anything-mark.png?v=folded-a-1`,
}: {
  className?: string;
  source?: string;
}) => {
  const mask = `url("${source}")`;
  return (
    <span className={className} aria-hidden="true">
      <span className="brand-glyph" style={{ maskImage: mask, WebkitMaskImage: mask }} />
    </span>
  );
};
