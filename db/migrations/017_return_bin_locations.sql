CREATE TABLE return_bin_locations (
  return_id uuid NOT NULL REFERENCES returns,
  bin_id uuid NOT NULL REFERENCES warehouse_bins,
  quantity integer NOT NULL CHECK (quantity > 0),
  document_id uuid NOT NULL REFERENCES business_documents,
  PRIMARY KEY (return_id, bin_id)
);
CREATE INDEX quarantine_returns_by_stock ON returns (org_id, product_id, warehouse_id)
  WHERE status = 'QUARANTINE';
CREATE INDEX return_intake_reference ON business_documents (org_id, (data->>'returnId'))
  WHERE kind = 'RETURN_INTAKE';
CREATE TRIGGER immutable_return_locations BEFORE UPDATE OR DELETE ON return_bin_locations
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_change();
