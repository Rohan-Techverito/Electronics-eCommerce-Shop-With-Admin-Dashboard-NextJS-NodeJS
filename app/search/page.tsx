import { ProductItem, SectionTitle } from "@/components";
import apiClient from "@/lib/api";
import Link from "next/link";
import React from "react";
import { sanitize } from "@/lib/sanitize";

interface Props {
  searchParams: { search?: string; page?: string };
}

// sending api request for search results for a given search text
const SearchPage = async ({ searchParams }: Props) => {
  const sp = await searchParams;
  const requestedPage = Number(sp?.page);
  const page =
    Number.isInteger(requestedPage) && requestedPage >= 0 ? requestedPage : 0;
  const pageSize = 20;
  let products = [];
  let totalPages = 0;

  try {
    const data = await apiClient.get(
      `/api/search?query=${encodeURIComponent(
        sp?.search || ""
      )}&page=${page}&size=${pageSize}`
    );

    if (!data.ok) {
      console.error('Failed to fetch search results:', data.statusText);
      products = [];
    } else {
      const result = await data.json();
      products = Array.isArray(result)
        ? result
        : Array.isArray(result?.content)
          ? result.content
          : [];
      totalPages =
        typeof result?.totalPages === "number"
          ? result.totalPages
          : Array.isArray(result) && result.length > 0
            ? 1
            : 0;
    }
  } catch (error) {
    console.error('Error fetching search results:', error);
    products = [];
  }

  const searchHref = (targetPage: number) =>
    `/search?search=${encodeURIComponent(sp?.search || "")}&page=${targetPage}`;

  return (
    <div>
      <SectionTitle title="Search Page" path="Home | Search" />
      <div className="max-w-screen-2xl mx-auto">
        {sp?.search && (
          <h3 className="text-4xl text-center py-10 max-sm:text-3xl">
            Showing results for {sanitize(sp?.search)}
          </h3>
        )}
        <div className="grid grid-cols-4 justify-items-center gap-x-2 gap-y-5 max-[1300px]:grid-cols-3 max-lg:grid-cols-2 max-[500px]:grid-cols-1">
          {products.length > 0 ? (
            products.map((product: any) => (
              <ProductItem key={product.id} product={product} color="black" />
            ))
          ) : (
            <h3 className="text-3xl mt-5 text-center w-full col-span-full max-[1000px]:text-2xl max-[500px]:text-lg">
              No products found for specified query
            </h3>
          )}
        </div>
        {totalPages > 1 && (
          <div className="flex justify-center items-center gap-4 py-8">
            {page > 0 ? (
              <Link className="btn" href={searchHref(page - 1)}>
                Previous
              </Link>
            ) : (
              <span className="btn btn-disabled">Previous</span>
            )}
            <span>
              Page {page + 1} of {totalPages}
            </span>
            {page + 1 < totalPages ? (
              <Link className="btn" href={searchHref(page + 1)}>
                Next
              </Link>
            ) : (
              <span className="btn btn-disabled">Next</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SearchPage;

/*

*/
