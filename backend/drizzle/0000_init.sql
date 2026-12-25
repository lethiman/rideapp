-- Trigger dùng chung: các bảng có cột updated_at sẽ gắn hàm này.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
