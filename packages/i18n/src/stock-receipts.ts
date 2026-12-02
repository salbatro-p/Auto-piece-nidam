export const stockReceiptMessages = {
  receivingLine: ['Receipt line {number}', 'Ligne de réception {number}', 'سطر الاستلام {number}'],
  addReceivingLine: ['Add another line', 'Ajouter une ligne', 'إضافة سطر آخر'],
  removeReceivingLine: ['Remove line {number}', 'Retirer la ligne {number}', 'حذف السطر {number}'],
  defaultReceivingBin: ['Receiving area', 'Zone de réception', 'منطقة الاستلام'],
  deliveryReference: ['Delivery note reference', 'Référence du bon de livraison', 'مرجع وصل التسليم'],
  receiptTotalPieces: ['Total pieces: {pieces}', 'Total des pièces : {pieces}', 'مجموع القطع: {pieces}'],
  receiptLineCalculation: ['{count} × {pack} = {pieces} pieces', '{count} × {pack} = {pieces} pièces', '{count} × {pack} = {pieces} قطعة'],
  receiptNeedsProduct: ['Choose a product on each line.', 'Choisissez un produit pour chaque ligne.', 'اختر قطعة لكل سطر.'],
  receiptNeedsReference: ['Enter the delivery note reference (2–120 characters).', 'Saisissez la référence du bon de livraison (2 à 120 caractères).', 'أدخل مرجع وصل التسليم (من حرفين إلى 120 حرفاً).'],
  receiptPurchase: ['Purchase order', 'Bon de commande', 'طلب الشراء'],
  receiptOrderId: ['Enter another order ID', 'Saisir un autre identifiant de commande', 'إدخال معرّف طلب آخر'],
} as const;
