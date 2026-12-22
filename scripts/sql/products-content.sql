-- Product photographs and their colours, for products stored before a photograph belonged to the
-- only colour of its product. To be run once, with the products migration (it may be run again
-- without harm). Technical drawings (role 'flat') stay for every colour.
--
-- Which products: those with one colour, and those with several where no photograph names a colour
-- (they were uploaded while there was one). Their photographs go to the first colour. A product
-- where the office has already given a photograph to a colour keeps its "All colours" photographs.
with first_colour as (
  select distinct on (product_id) product_id, id as colour_id
  from product_colours
  order by product_id, sort, id
)
update product_images i
set colour_id = f.colour_id
from first_colour f
where i.product_id = f.product_id
  and i.colour_id is null
  and i.role <> 'flat'
  and not exists (
    select 1 from product_images tied
    where tied.product_id = i.product_id and tied.colour_id is not null and tied.role <> 'flat'
  );
