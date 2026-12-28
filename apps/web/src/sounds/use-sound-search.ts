import { useSoundsStore } from "@/sounds/sounds-store";

export function useSoundSearch(_params: {
	query: string;
	commercialOnly: boolean;
}) {
	const {
		searchResults,
		isSearching,
		searchError,
		hasNextPage,
		isLoadingMore,
		totalCount,
	} = useSoundsStore();

	return {
		results: searchResults,
		isLoading: isSearching,
		error: searchError,
		loadMore: async () => {},
		hasNextPage,
		isLoadingMore,
		totalCount,
	};
}
