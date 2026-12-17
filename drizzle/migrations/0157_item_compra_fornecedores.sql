-- 0157 — Fornecedores do item de compra (pedido do Felipe, 17/12/2026): em Configurações › Encaminhamento ›
-- Solicitação de compra › Editar item, o item pode ter um ou mais fornecedores vinculados.
ALTER TABLE public.purchase_items ADD COLUMN IF NOT EXISTS supplier_ids uuid[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.purchase_items.supplier_ids IS 'Fornecedores (purchase_suppliers.id) que vendem este item.';
